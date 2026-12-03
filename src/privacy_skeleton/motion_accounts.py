"""Account and one-use invitation storage for the hosted motion workspace."""

from contextlib import closing
from dataclasses import dataclass
import hashlib
import json
import re
import secrets
import sqlite3
import time


USERNAME = re.compile(r'[a-zA-Z0-9][a-zA-Z0-9_-]{1,31}\Z')
INVITE = re.compile(r'[A-Za-z0-9_-]{24}\Z')
INVITE_AGE = 7 * 24 * 60 * 60


def password_digest(password, salt):
    return hashlib.scrypt(password.encode('utf-8'), salt=salt, n=2**16, r=8, p=2,
                          maxmem=96 * 1024**2, dklen=32)


@dataclass(frozen=True)
class Account:
    id: str
    username: str
    salt: bytes
    digest: bytes
    admin: bool


class MotionAccounts:
    def __init__(self, original):
        self.path = original.with_name('motion-accounts.sqlite3')
        legacy = json.loads(original.read_text(encoding='utf-8'))
        name, salt, digest = legacy['username'], bytes.fromhex(legacy['salt']), bytes.fromhex(legacy['digest'])
        if not USERNAME.fullmatch(name) or len(salt) != 24 or len(digest) != 32:
            raise ValueError('Invalid original admin account')
        with closing(self.connect()) as db, db:
            db.executescript('''CREATE TABLE IF NOT EXISTS accounts (
                id TEXT PRIMARY KEY, username TEXT NOT NULL COLLATE NOCASE UNIQUE,
                salt BLOB NOT NULL, digest BLOB NOT NULL, admin INTEGER NOT NULL DEFAULT 0);
                CREATE TABLE IF NOT EXISTS invites (
                id TEXT PRIMARY KEY, digest BLOB NOT NULL UNIQUE, expires INTEGER NOT NULL,
                consumed INTEGER, revoked INTEGER);''')
            db.execute('INSERT OR IGNORE INTO accounts VALUES (?, ?, ?, ?, 1)',
                       (secrets.token_hex(16), name, salt, digest))

    def connect(self):
        return sqlite3.connect(self.path, timeout=8)

    def find(self, username):
        with closing(self.connect()) as db:
            row = db.execute('SELECT id, username, salt, digest, admin FROM accounts WHERE username = ?',
                             (username,)).fetchone()
        return Account(*row) if row else None

    def create_invite(self):
        code = secrets.token_urlsafe(18)
        with closing(self.connect()) as db, db:
            db.execute('BEGIN IMMEDIATE')
            now = int(time.time())
            db.execute('DELETE FROM invites WHERE expires <= ?', (now,))
            active = db.execute('SELECT count(*) FROM invites WHERE consumed IS NULL AND revoked IS NULL').fetchone()[0]
            if active >= 30:
                return None
            db.execute('INSERT INTO invites (id,digest,expires) VALUES (?, ?, ?)',
                       (secrets.token_hex(12), hashlib.sha256(code.encode()).digest(), now + INVITE_AGE))
        return code

    def list_invites(self):
        with closing(self.connect()) as db:
            return db.execute('SELECT id, expires FROM invites WHERE expires > ? AND consumed IS NULL '
                              'AND revoked IS NULL ORDER BY expires DESC', (int(time.time()),)).fetchall()

    def revoke_invite(self, identifier):
        with closing(self.connect()) as db, db:
            db.execute('UPDATE invites SET revoked = ? WHERE id = ? AND consumed IS NULL',
                       (int(time.time()), identifier))

    def register(self, username, password, code):
        account_id = secrets.token_hex(16)
        salt = secrets.token_bytes(24)
        invite_digest = hashlib.sha256(code.encode()).digest()
        # Cheap rejection before password hashing; recheck and consume atomically.
        with closing(self.connect()) as db:
            row = db.execute('SELECT id FROM invites WHERE digest = ? AND expires > ? '
                             'AND consumed IS NULL AND revoked IS NULL', (invite_digest, int(time.time()))).fetchone()
            if not row:
                return None
            digest = password_digest(password, salt)
            with db:
                db.execute('BEGIN IMMEDIATE')
                now = int(time.time())
                used = db.execute('UPDATE invites SET consumed = ? WHERE id = ? AND expires > ? '
                                  'AND consumed IS NULL AND revoked IS NULL', (now, row[0], now))
                if not used.rowcount:
                    return None
                db.execute('INSERT INTO accounts VALUES (?, ?, ?, ?, 0)', (account_id, username, salt, digest))
        return Account(account_id, username, salt, digest, False)
