# 运动分析

邀请码注册、动作分析和账户训练记录。依赖 `skeleton-pose-core==0.1.0`。使用 Python 3.12 Linux CPU，代码来源见 `SOURCE.json`。

## 构建与运行

1. 从对应标签构建两份 wheel。将两份 wheel 和 `deploy/motion/requirements-linux.txt` 列出的 Linux CPU 依赖放到同一目录。
2. 将 `runtime-artifacts.json` 固定的权重和公开示例资源按原相对路径准备好。运行 `python build_release.py --wheels WHEELS --resources RESOURCES --out NEW_RELEASE`。输入需符合 SHA-256，输出目录为新目录。
3. 用 `PYTHONPATH=NEW_RELEASE/src python -m privacy_skeleton.motion_hosted --preflight` 加载并核对 CPU 模型。服务读取 `MOTION_PUBLIC_ORIGIN`、`MOTION_ACCOUNT_FILE`、`MOTION_HISTORY_DIR`。首次账户可用 `--create-account PATH` 交互建立。运行 `PYTHONPATH=NEW_RELEASE/src python -m privacy_skeleton.motion_hosted --port 18426`。

HTTP 监听回环。生产通过 HTTPS 反代传递对应 Host 和 X-Forwarded-Proto。账户与训练记录应放在发布目录之外。保留已验证的上一版，先在备用回环端口验收，再切换运行目录。复位目录并重启后可继续读取同一份账户与记录。
