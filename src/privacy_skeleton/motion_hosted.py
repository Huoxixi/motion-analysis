"""HTTPS motion workspace with invited accounts and isolated demo sessions."""

import argparse
import getpass
import hashlib
import hmac
from http.cookies import CookieError, SimpleCookie
from html import escape
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import sqlite3
import tempfile
import threading
import time
import weakref
from urllib.parse import parse_qs, urlsplit

from .app_errors import AppRequestError
from .motion_accounts import INVITE, MotionAccounts, USERNAME, password_digest
from .motion_history import MotionHistory
from .paths import ROOT

SESSION_SECONDS = 8 * 60 * 60
DEMO_SECONDS = 60 * 60
DEMO_SLOTS = 32
PASSWORD_MIN_LENGTH = 8
PASSWORD_MAX_LENGTH = 128
COOKIE = '__Host-motion_session'
STATIC = {'/appearance.js', '/interface.css', '/interface-sheets.js', '/studio-source.js',
          '/squat-assessment.js', '/workbench-state.js', '/icon.svg',
          '/squat-room.html', '/squat-room.css', '/squat-room.js', '/squat-room-data.js',
          '/squat-room-boot.js', '/squat-room-launch.js', '/assets/squat-room.bin',
          '/assets/squat-sample-rig3d.json'}
ROOM_LIBS = {'/model-lib/three/build/three.module.min.js', '/model-lib/three/build/three.core.min.js'}
READ_API = {'/api/app/status', '/api/app/motion/version', '/api/app/motion/reference',
            '/api/app/motion/demos', '/api/app/motion/cached', '/api/app/motion/history', '/api/app/motion/coach-config'}
WRITE_API = {'/api/app/session', '/api/app/frame', '/api/app/motion/prepare',
             '/api/app/motion/subject-scan', '/api/app/motion/subject-check',
             '/api/app/motion/report', '/api/app/motion/review', '/api/app/motion/interpret',
             '/api/app/motion/coach-config',
             '/api/app/motion/history/save', '/api/app/motion/history/remove',
             '/api/app/motion/history/compare-reference', '/api/app/motion/history/explain-reference',
             '/api/app/motion/history/set-reference'}
LOGIN_ASSETS = {'/motion-sign-in.css': 'text/css; charset=utf-8',
                '/motion-sign-in.js': 'text/javascript; charset=utf-8',
                '/motion-hosted-client.js': 'text/javascript; charset=utf-8',
                '/motion-ios.css': 'text/css; charset=utf-8',
                '/appearance.js': 'text/javascript; charset=utf-8',
                '/interface-sheets.js': 'text/javascript; charset=utf-8'}


def create_account(path):
    username = input('运动分析用户名（2–32 位字母、数字、下划线或连字符）: ').strip()
    if not USERNAME.fullmatch(username):
        raise SystemExit('用户名格式不正确。')
    password = getpass.getpass(f'设置运动分析密码（至少 {PASSWORD_MIN_LENGTH} 个字符）: ')
    confirmation = getpass.getpass('再输入一次运动分析密码: ')
    if not PASSWORD_MIN_LENGTH <= len(password) <= PASSWORD_MAX_LENGTH or password != confirmation:
        raise SystemExit(f'密码长度须为 {PASSWORD_MIN_LENGTH}–{PASSWORD_MAX_LENGTH} 个字符，两次输入必须一致。')
    salt = secrets.token_bytes(24)
    record = {'username': username, 'salt': salt.hex(), 'digest': password_digest(password, salt).hex()}
    with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), 'w', encoding='utf-8') as out:
        json.dump(record, out)
        out.write('\n')


class DemoAccount:
    """Never inserted into the member database. Keep storage alive for in-flight requests."""

    admin = False
    username = '访客'

    def __init__(self):
        self.id = 'demo-' + secrets.token_hex(16)
        temporary = tempfile.TemporaryDirectory(prefix='motion-demo-')
        weakref.finalize(self, temporary.cleanup)
        self.history = MotionHistory(Path(temporary.name), disk_limit=128 * 1024**2)


class HostedMotion:
    def __init__(self, origin, account_file):
        parsed = urlsplit(origin)
        if parsed.scheme != 'https' or not parsed.hostname or origin != 'https://' + parsed.netloc or parsed.username:
            raise ValueError('Expected public HTTPS origin')
        self.origin = origin
        self.host = parsed.netloc
        self.accounts = MotionAccounts(account_file)
        self.login_gate = threading.BoundedSemaphore(1)
        self.session_lock = threading.Lock()
        self.history_lock = threading.Lock()
        self.sessions = {}
        self.demo_timers = {}

    @staticmethod
    def redirect(request, location, cookie=None):
        headers = {'Location': location}
        if cookie:
            headers['Set-Cookie'] = cookie
        request.reply(303, b'', 'text/plain; charset=utf-8', headers)

    @staticmethod
    def login_page(request, status=200, message='', *, register=False):
        page = (ROOT / 'web/app' / ('motion-register.html' if register else 'motion-sign-in.html')).read_text(encoding='utf-8')
        error = f'<p class="form-error" role="alert">{escape(message)}</p>' if message else ''
        request.reply(status, page.replace('<!-- form-error -->', error).encode('utf-8'), 'text/html; charset=utf-8')

    @staticmethod
    def cookie(value, age):
        return f'{COOKIE}={value}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age={age}'

    def token(self, request):
        try:
            item = SimpleCookie(request.headers.get('Cookie', '')).get(COOKIE)
        except CookieError:
            return ''
        return item.value if item and re.fullmatch(r'[A-Za-z0-9_-]{43}', item.value) else ''

    def signed_in(self, token):
        with self.session_lock:
            session = self.sessions.get(token)
            if session and session[1] > time.monotonic():
                return session[0]
            if token not in self.demo_timers:
                self.sessions.pop(token, None)
        return None

    def end_session(self, token, state):
        with self.session_lock:
            revoked = self.sessions.pop(token, None)
            timer = self.demo_timers.pop(token, None)
        if timer:
            timer.cancel()
        if revoked:
            state.end_hosted_session(revoked[0].id)
            state.coach_config({'action': 'clear'}, owner=revoked[0].id)

    def start_demo(self, request):
        if request.motion_account:
            return self.redirect(request, '/')
        if request.headers.get('Transfer-Encoding') or request.headers.get('Content-Length', '0') != '0':
            return request.failure(400, 'invalid_demo_request')
        token = secrets.token_urlsafe(32)
        timer = threading.Timer(DEMO_SECONDS, self.end_session, args=(token, request.server.app_state))
        timer.daemon = True
        with self.session_lock:
            if len(self.demo_timers) >= DEMO_SLOTS:
                busy = True
            else:
                busy = False
                self.sessions[token] = (DemoAccount(), time.monotonic() + DEMO_SECONDS)
                self.demo_timers[token] = timer
                timer.start()
        if busy:
            return self.login_page(request, 429, '当前演示人数较多，请稍后重试。')
        self.redirect(request, '/', self.cookie(token, DEMO_SECONDS))

    def finish_login(self, request, account):
        now = time.monotonic()
        token = secrets.token_urlsafe(32)
        with self.session_lock:
            self.sessions = {key: value for key, value in self.sessions.items()
                             if key in self.demo_timers or (value[1] > now and value[0].id != account.id)}
            self.sessions[token] = (account, now + SESSION_SECONDS)
        request.server.app_state.end_hosted_session(account.id)
        self.redirect(request, '/', self.cookie(token, SESSION_SECONDS))

    @staticmethod
    def read_form(request, names):
        if request.headers.get('Content-Type', '').split(';')[0] != 'application/x-www-form-urlencoded':
            raise ValueError('form type')
        if request.headers.get('Transfer-Encoding'):
            raise ValueError('form encoding')
        try:
            length = int(request.headers.get('Content-Length', ''))
            if not 0 < length <= 4096:
                raise ValueError('Invalid form size')
            form = parse_qs(request.rfile.read(length).decode('utf-8'), errors='strict',
                            strict_parsing=True, max_num_fields=len(names))
            if set(form) != set(names) or any(len(form[k]) != 1 for k in names):
                raise ValueError('form fields')
            return [form[name][0] for name in names]
        except (ValueError, KeyError, OSError):
            raise ValueError('invalid form') from None

    def auth_form(self, request, register):
        def render(status, message):
            return self.login_page(request, status, message, register=register)

        names = ['username', 'password', 'invite'] if register else ['username', 'password']
        try:
            username, password, *extra = self.read_form(request, names)
            if register and not PASSWORD_MIN_LENGTH <= len(password) <= PASSWORD_MAX_LENGTH:
                return render(400, f'密码须为 {PASSWORD_MIN_LENGTH}–{PASSWORD_MAX_LENGTH} 个字符。')
            if len(username) > 32 or len(password) > PASSWORD_MAX_LENGTH:
                raise ValueError()
            if register and (not USERNAME.fullmatch(username) or not INVITE.fullmatch(extra[0].strip())):
                return render(400, '请检查邀请码和用户名格式。')
        except ValueError:
            return render(400, '请完整填写表单后重试。')
        if not self.login_gate.acquire(blocking=False):
            return render(429, '请求较多，请稍后再试。')
        try:
            if register:
                account = self.accounts.register(username, password, extra[0].strip())
            else:
                account = self.accounts.find(username)
                candidate = password_digest(password, account.salt if account else bytes(24))
                if not account or not hmac.compare_digest(candidate, account.digest):
                    account = None
        except sqlite3.IntegrityError:
            return render(409, '用户名已被使用，请换一个再试。')
        except sqlite3.Error:
            return render(503, '服务暂时不可用，请稍后再试。')
        finally:
            self.login_gate.release()
        if not account:
            return render(401, '邀请码无效、已过期或已被使用。' if register else '用户名或密码不正确。')
        self.finish_login(request, account)

    def invite_page(self, request, account):
        if not account or not account.admin:
            return request.failure(403, 'request_not_allowed')
        code, message = None, ''
        try:
            if request.command == 'POST':
                action, = self.read_form(request, ['action'])
                if action == 'create':
                    code = self.accounts.create_invite()
                    if not code:
                        message = '待使用的邀请码已达上限，请撤销旧码或等其到期。'
                elif re.fullmatch(r'revoke:[a-f0-9]{24}', action):
                    self.accounts.revoke_invite(action[7:])
                    return self.redirect(request, '/invites')
                else:
                    raise ValueError()
            rows = self.accounts.list_invites()
        except (ValueError, sqlite3.Error):
            return request.failure(400, 'invalid_invite_request')
        template = (ROOT / 'web/app/motion-invites.html').read_text(encoding='utf-8')
        created = ('<section class="invite-result" aria-live="polite"><label for="new-code">新邀请码</label>'
                   f'<input id="new-code" value="{escape(code)}" readonly><button class="auth-link" '
                   'id="copy-code" type="button" hidden>复制</button><p>请在离开此页前复制邀请码。</p></section>') if code else ''
        entries = ''.join(f'<li><span>有效至 <time datetime="{time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(expires))}">'
                          f'{time.strftime("%Y-%m-%d %H:%M UTC", time.gmtime(expires))}</time></span>'
                          '<form action="/invites" method="post">'
                          f'<button name="action" value="revoke:{identifier}">撤销</button></form></li>'
                          for identifier, expires in rows)
        page = template.replace('<!-- invite-result -->', created).replace('<!-- invite-rows -->', entries or '<li>暂无待使用的邀请码</li>')
        page = page.replace('<!-- form-error -->', f'<p class="form-error" role="alert">{escape(message)}</p>' if message else '')
        request.reply(200, page.encode('utf-8'), 'text/html; charset=utf-8')

    @staticmethod
    def account_history(account, history):
        if isinstance(account, DemoAccount):
            return account.history
        return history if account.admin else MotionHistory(history.directory / 'members' / account.id)

    def save_history(self, history, data, *args):
        with self.history_lock:
            disk = history.directory
            while not disk.exists():
                disk = disk.parent
            if shutil.disk_usage(disk).free < 448 * 1024**2 + 2 * len(data):
                raise AppRequestError(507, 'history_storage_full')
            return history.save(data, *args)

    def admit(self, request):
        path, _, query = request.path.partition('?')
        if (request.headers.get('Host') != self.host or request.headers.get('X-Forwarded-Proto') != 'https'
                or request.headers.get('Origin') not in (None, self.origin)
                or (request.command == 'POST' and request.headers.get('Origin') != self.origin)):
            request.failure(403, 'request_not_allowed')
            return False
        post = request.command == 'POST'
        token = self.token(request)
        account = self.signed_in(token)
        request.motion_account = account
        if request.path == '/demo' and post:
            self.start_demo(request)
            return False
        if path in ('/', '/login', '/register') and not query and not post:
            if account and path == '/':
                request.path = '/motion-studio.html'
                return True
            if account:
                self.redirect(request, '/')
            else:
                self.login_page(request, register=path == '/register')
            return False
        if request.path in ('/login', '/register') and post:
            if isinstance(account, DemoAccount):
                self.redirect(request, '/')
                return False
            self.auth_form(request, path == '/register')
            return False
        if request.path == '/invites':
            self.invite_page(request, account)
            return False
        if request.path == '/logout' and post:
            self.end_session(token, request.server.app_state)
            self.redirect(request, '/', self.cookie('', 0))
            return False
        if not post and not query and path in LOGIN_ASSETS:
            request.reply(200, (ROOT / 'web/app' / path[1:]).read_bytes(), LOGIN_ASSETS[path])
            return False
        if path == '/icon.svg' and not post and not query and not account:
            request.reply(200, (ROOT / 'web/app/icon.svg').read_bytes(), 'image/svg+xml')
            return False

        from .app_server import STATIC_FILES
        asset = (path in STATIC_FILES and (path in STATIC or path.startswith(('/motion-', '/motion.',
                     '/assets/motion-', '/vendor/media-chrome/')))) or path in (
                     '/assets/motion-sample.mp4', '/assets/motion-sample.webm') or (path in ROOM_LIBS and not query)
        history = re.fullmatch(r'/api/app/motion/history/[0-9a-f]{64}', path)
        allowed = (not query and path in WRITE_API) if post else (asset or (not query and (path in READ_API or history)))
        if not allowed:
            request.failure(404, 'not_found')
            return False
        if account:
            if isinstance(account, DemoAccount) and path == '/api/app/motion/coach-config' and post:
                request.failure(403, 'account_required')
                return False
            if path.startswith('/api/') and request.headers.get('X-Motion-Account') != account.id:
                request.reply(409, b'{"error":"account_changed"}', extra_headers={'X-Motion-Account-Changed': '1'})
                return False
            if path == '/assets/motion-study.webp':
                request.path = '/assets/motion-guide-side.webp'
            return True
        if not post and path.endswith('.html'):
            self.redirect(request, '/login')
        else:
            request.failure(401, 'sign_in_required')
        return False

    @staticmethod
    def adapt_page(filename, data, account):
        demo = isinstance(account, DemoAccount)
        if demo and filename == 'motion-studio.html':
            data = data.replace(b'<!-- hosted-account -->', (
                '<div class="account-group"><div class="setting"><span>访客演示</span>'
                '<strong>有效期 1 小时</strong></div>'
                '<p>本次记录仅供你查看，退出或到期后清除。需要保留时请先导出复盘文件。</p>'
                '<form action="/logout" method="post"><button type="submit" class="sign-out">'
                '退出演示并清除记录</button></form></div>').encode())
            data = data.replace(b'<details id="coach-api-settings">', b'<details id="coach-api-settings" hidden>')
            data = data.replace('本机训练记录'.encode(), '本次演示记录'.encode())
            data = data.replace('>运动复盘</span>'.encode(), '>运动分析 · 演示</span>'.encode())
        replacements = {
            'motion-studio.html': {
                '本机训练记录': '账户训练记录',
                '运动复盘': '运动分析',
                '<!-- hosted-account -->': '<div class="account-group"><div class="setting">'
                    '<span>当前账号</span><strong>' + escape(account.username) + '</strong></div>'
                    + ('<a class="setting" href="/invites">管理邀请码<span aria-hidden="true">›</span></a>' if account.admin else '')
                    + '<form action="/logout" method="post"><button type="submit" class="sign-out">退出登录</button></form></div>',
            },
            'motion-studio.js': {' · 运动复盘': ' · 运动分析'},
            'motion.html': {
                '在本机分析最长 60 秒的训练视频。': '支持 60 秒以内的视频，抽帧上传分析。',
                '正在连接本机服务…': '正在连接分析服务…',
                '>本机处理<': '>服务器分析<',
                '<body': '<body data-hosted',
                '<p><a href="/">视频工作台</a> · <a href="/examples.html">典型视频</a></p>': '',
            },
            'motion-history.html': {'正在读取本机记录…': '正在读取账户记录…'},
            'motion-history.js': {'本机训练记录暂时无法读取。': '暂时无法读取账户记录。'},
            'motion-workbench.js': {'选定后准备对应的分析模组。': ''},
            'motion.js': {
                '本机分析准备未完成': '分析服务尚未准备完成',
                '请用项目里的「启动运动分析」重新打开。': '请刷新页面后重试。',
                '未连接本机服务，请重新启动 App。': '未连接分析服务。请刷新页面并确认已登录。',
                '本机记录保存失败': '账户记录保存失败',
            },
        }.get(filename)
        if filename == 'motion.css':
            return data + b'\n[data-hosted] .cached-entry label, [data-hosted] #load-cache { display: none; }\n'
        if replacements:
            for old, new in replacements.items():
                data = data.replace(old.encode('utf-8'), new.encode('utf-8'))
        if filename in ('motion-studio.html', 'motion.html', 'motion-history.html', 'motion-analysis.html'):
            stamp = f'<html data-motion-account="{account.id}"' + (' data-motion-legacy' if account.admin else '')
            if demo:
                stamp += ' data-motion-demo'
            data = data.replace(b'<html', stamp.encode('ascii'), 1)
            data = data.replace(b'</head>', b'<link rel="stylesheet" href="/motion-ios.css">\n'
                                b'<script src="/motion-hosted-client.js"></script>\n</head>', 1)
        return data


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--create-account', type=Path)
    parser.add_argument('--preflight', action='store_true')
    parser.add_argument('--port', type=int, default=18426)
    args = parser.parse_args()
    if args.create_account:
        create_account(args.create_account)
        return

    from .app_server import AppState, create_server
    state = AppState('cpu')
    if args.preflight:
        state.prepare_observation_models(require_current=True)
        print('Motion models loaded on CPU:', state.version_metadata['app_revision'], flush=True)
        return
    account = Path(os.environ['MOTION_ACCOUNT_FILE'])
    history = MotionHistory(Path(os.environ['MOTION_HISTORY_DIR']))
    hosted = HostedMotion(os.environ['MOTION_PUBLIC_ORIGIN'], account)
    with create_server(args.port, state=state, motion_history=history, hosted=hosted) as server:
        server.serve_forever()


if __name__ == '__main__':
    main()
