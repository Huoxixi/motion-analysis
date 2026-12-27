# 运动分析

从动作百科了解动作，在数字分身中观察示范和录像还原，再通过视频分析与训练记录复看自己的练习。[官网入口](https://www.panyandingxian.cn/)提供「免登录演示」和邀请码注册。

## 本版功能

- **动作百科**收录自重深蹲、俯卧撑、平板支撑、臀桥和猫牛式。先看肌群图及作用，再按插图读动作步骤和检查标准，最后进入能播放、暂停和旋转的三维白模。可以按动作、肌群或要点搜索。
- **数字分身**提供视角与结构切换、侧面示范、叠加与并排对照。示例复盘位于数字分身内。百科仅自重深蹲有真人样片，其他动作仅作教学示范。
- **视频分析**支持导入短录像。示例使用预先配准的双侧数据。官网新上传的侧拍深蹲在观测完整时使用单侧对称估算，教学模型与原片读数分开显示。
- **训练记录**支持导入、保存和重开。访客使用独立临时目录，会话最长 1 小时。退出演示会清除访客记录。需要长期保留的内容请在退出前导出。个人解读服务密钥和邀请码管理仅限有相应权限的正式账号。

## 从源码组装

这里发布运动分析模块及其 Web 资源。使用 Python 3.12、Linux x86_64 和 CPU 推理。完整服务还需要项目配套的共享姿态模块、模型权重与实拍资源。它们独立管理，公开仓库不含这些资源、账号、数据库或用户上传的录像。

1. 在本仓库根目录运行 `python -m pip wheel --no-deps --wheel-dir WHEELS .`。将 `skeleton-pose-core==0.1.0` 的配套 wheel 和 [Linux CPU 依赖](deploy/motion/requirements-linux.txt)所列 wheel 一并放入 `WHEELS`。
2. 按 [资源清单](runtime-artifacts.json) 在 `RESOURCES` 下准备获准使用的文件，保持相对路径。清单包括四个推理模型、深蹲样片及配套数据，以及相对原共享 wheel 有更新的计算模块。组装时逐项核对文件大小和 SHA-256。
3. 运行 `python build_release.py --wheels WHEELS --resources RESOURCES --out NEW_RELEASE`。输出目录需要是新路径。
4. 在输出目录运行 `PYTHONPATH=src python -m privacy_skeleton.motion_hosted --preflight`，核对 CPU 模型与 [本版修订号](SOURCE.json)。首次建立管理员用 `PYTHONPATH=src python -m privacy_skeleton.motion_hosted --create-account PATH`。
5. 在服务环境设置 `MOTION_PUBLIC_ORIGIN`、`MOTION_ACCOUNT_FILE`、`MOTION_HISTORY_DIR`。运行 `PYTHONPATH=src python -m privacy_skeleton.motion_hosted --port 18426`。服务监听回环地址，通过 HTTPS 反向代理传递原 Host 与 X-Forwarded-Proto。账号和记录放在发布目录之外。

[官网访客检查脚本](deploy/motion/check-public-demo.cjs)使用 Node 与 Playwright，按指定修订核对免登录入口、五个动作、样片、数字分身和退出。仅在已授权的官网发布后执行。历史版的 `check_release.py` 用于拆仓对照，保留原始基线。

## 资源及署名

- 侧拍深蹲来自 S Ashlesh Pai 的 [Multi-View Fitness Dataset v1](https://doi.org/10.17632/kgbb3yn47p.1)，按 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 缩放、转码和标注。示例片段的起点、低位与回站按原片时钟对齐。
- 动作百科的男女示范网格使用 MakeHuman Community 的 [MPFB 2 成人体形基础数据](https://github.com/makehumancommunity/mpfb2/tree/30c159e4632ce72a6c0c6ec9650987cf432608cc/src/mpfb/data)，遵循[核心数据许可](https://static.makehumancommunity.org/mpfb/faq/can_i_sell_models.html)。本项目调整头部、身体比例、服装、材质及绑定。
- 数字分身的 `squat-room.bin` 由 Charleeh 的 [Écorché](https://github.com/Charleeh/ecorche/tree/320805e06aee51e2e6f6b22533eb2a59d43f2d4d) 改编，包含 BodyParts3D 和 Gauthier Kervyn 的 Z-Anatomy 数据。衍生网格按 CC BY-SA 4.0 提供。见[署名及原始许可](docs/motion-review-app/数字分身-教学空间/人体模型许可/ATTRIBUTION.md)和[模型改动说明](docs/motion-review-app/数字分身-教学空间/人体模型许可/模型说明.md)。其中原工程的重建工具与参考图由项目单独维护。
- Three.js r180 保留 [MIT 许可](.research/avatar-runtime/three/LICENSE)。其他依赖见[第三方说明](THIRD_PARTY_NOTICES.md)。
