# 第三方与迁入代码说明

## InstantHMR上半身融合研究（2026-11-18）

Mohamed Adjel、Kahina Chalabi、Vincent Bonnet / Naturalpad-studio，InstantHMR，代码`6b187eada5cf1deac6a2eaa1a85edcad7bfba660`，模型`fcde80ffe1181c946ef99251484c80083e8faede`。原README、LICENSE、LICENSE-SAM、inference.py／models.py／skeleton.py原样保存于`.research/instanthmr-20261118/source`，未修改；代码Apache-2.0，README另列training/mhr_cont.py及training/assets的SAM例外（未取得／调用这些训练部分）。实际medium权重和mhr-body graph按发布者SAM许可使用，medium另限非商业；MHR底层Apache2不覆盖整个所发graph的SAM条件。固定SHA、原文件、来源和研究执行范围见`licenses/instanthmr-medium-research-20261118.json`。未将权重／graph打包公开或默认接App。

项目`run_halfbody_instanthmr.py`直接调用原作者裁剪／归一化，新增现有骨架人物框适配、像素单位检查、固定CPU会话及输出核对；`build_upperbody_hybrid_poses.py`为自有方向融合／固定骨长绑定，作者模型源码未改。未采用其检测器、fit、滤波或训练。当前600帧执行完成，三维准确性／自然性／不退化未验收。Hash／VRCFT仅作连续分部位表情目标参考，没有复制付费资产或外部实现；当前几何开合控制为项目代码。视频、角色与MediaPipe许可沿原记录分别适用。

## MediaPipe原生33点本机研究（2026-11-16后续授权）

用户已明确允许这一次Google Pose Full模型下载和本机对照。实际官方`pose_landmarker_full/float16/1/pose_landmarker_full.task`为9,398,198B、SHA256 `5134a3aad27a58b93da0088d431f366da362b44e3ccfbe3462b3827a839011b1`；官方模型卡声明Apache-2.0，原卡保存在`.research/avatar-mediapipe-20261116`。运行时固定官方`@mediapipe/tasks-vision@0.10.32`，原package声明Apache-2.0，未改bundle／WASM、无安装脚本、未装进App；包无单独LICENSE，标准Apache全文从apache.org另存`licenses/mediapipe-tasks-vision-0.10.32-Apache-2.0.txt`，原版权头和`license-provenance.json`保留，不借其他项目版权声明。取得与完整性见同目录manifest；CPU/WASM六片701帧实际运行，仅本机，无远端请求或上传。33点转换与父子绑定为项目自写；手部21点组件沿原方案，未取得精手模型。质量仍有退化、未接正式App，模型输出不是真实深度／遮挡观测。

新转身源为Fanny Schertzer，*Grands battements et pirouettes*（2010），[Commons固定页面](https://commons.wikimedia.org/w/index.php?title=File:Grands_battements_et_pirouettes.ogv&oldid=1277286026)，选择CC BY-SA 3.0；原件、作者、许可及裁切缩放／研究对照派生说明随原件和输出保存，无作者背书。当前仅本机研究，未扩大原有代码、骨架权重、角色资产或其他视频的商用／传播边界；REF-AVATAR-034／SUCCESSOR-001及实测报告记录采用与失败。

## 商业许可复核补充（2026-11-16）

完整结论见[模型与3D组件商业许可复核](docs/模型与3D组件商业许可复核-20261116.md)和`verification/LIC-model-commercial-audit-20261116-v1.json`。当前正式源码仍调用YOLOX HumanArt、RTMW-L和固定YOLOv9-n；不是研究区全部模型。**不能将本项目、正式骨架权重或完整3D研究链标记为商业许可全部核清**：RTMW涉及COCO-WholeBody非商业标注条件，HumanArt检测与MotionBERT实际H36M检查点也有具体权重/数据授权缺口；不能仅凭代码Apache推定全部商用，也不直接断言数据许可自动传递至权重。

发布者现有README明确点名本地同文件名的YOLOv9-Wholebody34 n/t为PINTO的MIT重实现并允许demo再分发，有商用许可依据，不套用官方GPL版YOLOv9或Ultralytics YOLOv8的AGPL条款。Three.js/three-vrm仍MIT；本轮直接解析当前VRM原件，`commercialUsage=corporation`、修改/再分发允许、署名非强制，与旧记录exact。旧条“本机非商业研究”是当时执行范围，不是该皮套的商用禁令；角色仍按VRM Public License1.0及其设置，而非MIT/CC0。

EdgeSAM S-Lab、VGGHeads权重CC BY-NC4、SegFormer NVIDIA §3.3均有明确非商业限制，隔离研究状态保持。RVM GPL3、YOLOv8 AGPL3和本项目GPL3不能误称禁止商用，须按使用/分发方式履行对应义务。只调研的Motion2MixamoRig外层Apache不覆盖GVHMR/SMPL-X/MANO等全部上游；未安装/接入该链。本轮未申请/获得新商业授权、未换模型或扩大素材/权重/角色发布范围，旧许可与失败原文保留。

## 本机3D角色研究（2026-11-15）

人工辅助三维拟合使用SciPy1.18.1官方cp312/win_amd64 wheel，SHA256 `5e4d44984abc0020154ea81b247adeddcc3ac5527b975ff798bd1ba0adc513c2`；仅解压于`.research/avatar-fitter/packages/`，不安装进正式App。SciPy及其随包原生依赖完整许可保留于wheel目录，全文另存`licenses/scipy-1.18.1-LICENSE.txt`；BSD及内含其他组件条件分别适用，不重新授予统一许可。此库仅作CPU数值优化，不含姿态模型或权重。新增空间骨架/目标函数为本项目实现，求解方法参考SciPy官方least_squares文档，没有复制其算法实现。

隔离研究页使用Three.js 0.180.0及pixiv three-vrm 3.5.5官方npm发布包，原包未改，位于本机`.research/avatar-runtime/`，不随源码仓库上传。取得脚本显式下载固定版本并核npm SHA512完整性；MIT全文另保留在`licenses/three-0.180.0-MIT.txt`和`licenses/three-vrm-3.5.5-MIT.txt`。新增动作适配、旋转、三角形显示掩码和合成为本项目实现，未复制Motion2MixamoRig或RGB MoCap求解源码；采用其分层思路沿外部资料记录。

官方VRM1_Constraint_Twist_Sample v1.0.1为©2022 pixiv Inc.，采用VRM Public License1.0及文件内设置，不是MIT/CC0。固定Git blob `8ee8717df1af676c4ab89c2344d5bcd907d039f9`，本地SHA256 `12c2b97e95e700783a6a550dc0eee2d7880aeedccef9ae67bc4c5a2f0f2631a2`。原文件未改；运行时骨骼驱动和局部三角形隐藏不覆盖文件。实际许可设置及本机研究范围见`licenses/avatar-official-sample-20261115.json`和https://vrm.dev/licenses/1.0/ 。角色文件留本机，本次没有公开上传或再分发，不暗示作者背书。

提包研究视频继续受BEHAVE既有非商业研究许可约束；本机新成片旁的SOURCE-AND-LICENSE.md记录来源、角色、改动及人体覆盖未过，不追认为开放许可新素材。图形库可用不等于角色绑定/空间动作/手包遮挡或隐私覆盖已验收。

本项目迁入的原项目代码保留GPL-3.0，根LICENSE随包。vendor/rtmlib保留Apache-2.0与原NOTICE，包含本地CPU/DirectML修改。RTMW-L和YOLOX权重来自原有官方OpenMMLab导出，摘要在models/baseline/manifest.json；源码许可不自动覆盖权重与数据条件。

runtime/LICENSE.txt为CPython许可；runtime/Lib/site-packages中保留各依赖dist-info及LICENSE/NOTICE等。NumPy、ONNX Runtime、OpenCV、protobuf、flatbuffers、sympy及其依赖分别保留原许可。精确版本见requirements-runtime.txt。本地环境是从合法已有安装复制的自包含运行环境，不含旧业务数据。

src/privacy_skeleton/tracking_math.py逐函数提取原assignment/overlap，保留原语义；head_geometry.py按原文件迁入。新增在线关联、管线、服务和页面为本项目构架，不声称已证明动作准确性或隐私安全。

reference/evidence/旧公开版第三方声明.md仅记录历史发行范围，其中提及的Detectron2、岩点模型、Torch、字体等未因该声明自动迁入新运行环境。

公开发布前核对原生依赖、OpenCV/FFmpeg等的再分发义务与对应源码；本次没有公开发布。旧来源路径在迁移清单中仅作出处记录，不作运行路径。

## P1研究候选与导出工具（2026-10-31）

RTMO-t/MMPose、通用PP-HumanSeg/PaddleSeg及rtmlib来源、代码原许可、权重/数据条件边界见docs/P1模型来源与许可.md；原文保留于models/candidates/sources。离线转换工具Paddle/Paddle2ONNX/ONNX等在tools/export隔离，wheel许可与版本摘要保留，不作为默认直播依赖。精确自适应池化转换只改变导出图的算子表示、不改变训练权重。未来公开再分发另核查权重、训练数据与原生库条件。

## RTMO-s 拥抱研究候选（2026-11-13）

用户授权两条免训练路线后，单独取得OpenMMLab官方RTMO-s body7 640 ONNX包（2023-12-11）。原包、原始ONNX、batch1固定副本及来源/SHA在`models/candidates/rtmo-s-hug-research`保留；仅固定输入batch并推导形状，initializer字节不改，MMPose Apache-2.0源码许可副本保留为`LICENSE-MMPose.txt`。源码许可与模型/训练数据再分发条件分别核对，未授权任意商业再分发。只在本机研究脚本实际运行，候选因漏人和内存失败不进入默认App，不恢复RTMO-t旧失败。详见`docs/拥抱跨帧关联与预训练多人模型实测-20261113.md`及外部资料REF-HUG-RTMOS-001。

## YOLOv9 n/t离线头部试验（2026-11-01）

用户授权的两个Wholebody34头部检测权重由PINTO0309发布，基础架构为YOLOv9，未迁入或替换身体手脚模型。模型摘要、来源及限制在models/candidates/yolov9-heads/manifest.json，原模型目录MIT许可证与作者解码示例/许可证保留于同目录及sources。只用于四段授权EPFL对照，未接入直播；源码许可、训练数据和未来权重分发条件分别核对，不声称开源即可任意商业再分发。见docs/P2-YOLOv9头部四段对照.md。

## VGGHeads m离线头部试验（2026-11-01）

VGGHeads m ONNX来自Orest Kupyn作者Hugging Face发布，固定版本、实际长度/SHA及作者仓库来源见models/candidates/vggheads-m/manifest.json。作者预处理/NMS原文与MIT全文保留在sources，作为适配依据，不导入其Torch/FLAME实现；未下载网格资产。代码MIT与预训练权重页的CC-BY-NC-4.0标记分开记录，当前仅本机非商业研究，不声称任意商用或再分发已许可。只用于用户指定四段与YOLOv9 n的头部对照，未接入直播，详见docs/P2-VGGHeads-m头部四段对照.md。

## Tabler Icons 跑步图形（2026-11-09）

运动拍摄说明使用Tabler Icons v3.46.0 run.svg，Copyright (c) 2020-2026 Paweł Kuna，MIT。完整许可见licenses/tabler-icons-MIT.txt。来源：https://github.com/tabler/tabler-icons/blob/v3.46.0/icons/outline/run.svg 。本地调整颜色、显示尺寸/线宽并连接后腿到原髋点；自重/杯式深蹲图形由本项目绘制。只作拍摄示意，不作为动作标准。采用记录REF-MOTION-UI-002。

## Cutie 研究代码的仓库快照（2026-11-11）

`vendor/cutie-research` 以子模块固定到官方 https://github.com/hkchengrex/Cutie.git 的 `ec5cdd4cf16f75c73ad785a2f96fb97dbad4125a`，保留 MIT（本仓库另附 `licenses/cutie-MIT.txt`）。本机原有 `cutie/model/big_modules.py` 的禁隐式下载兼容性改动以 `licenses/cutie-research-local.patch` 保存；补丁包含原文件换行差异，用于精确还原已有研究代码，不是本轮新增算法。恢复代码时先取固定提交，再在子模块根应用该补丁，按同步说明核对 SHA256。研究环境、模型权重与视频不随仓库上传；正式 App 不依赖 Cutie，原研究质量/资源限制保持。采用记录沿用 REF-PRIV-010/013，不新增算法效果结论。


## CID 实例姿态研究（2026-11-13）

用户授权现成人物实例预训练模型后，研究区使用OpenMMLab MMPose v1.3.2（5408bc76f5b848cf925a0d1857899011d8c5b497）的CID/HRNet/FeatureMapProcessor与输入解码源码，原Apache-2.0文件头、完整LICENSE及固定源码快照保留于`.research/instance-pose-20261113/sources`；用于`scripts/cid_instance_model_20261113.py`。AST仅去除注册/导入/类型和训练框架依赖，保留原学习前向/预测与codec，新增最小BaseHead桥与隔离加载；局部改动/摘要见同轮implementation清单。官方CID-W32 COCO检查点361451491B与完整SHA位于`models/candidates/cid-hrnet-w32-hug-research/acquisition.json`，原权重不改、不训练；源码许可不替全部模型/训练数据授予再分发许可，仅本机研究。现有隔离PyTorch2.7.1+cpu、mmcv-lite2.2.0、mmengine0.10.7及各依赖许可沿研究环境原件保留，默认runtime/App不新增依赖。MIPNet官方快照仅权重/配置筛选，未执行其代码或取权重。原件、失败证据与其他模型保持。

## MotionBERT动作模型结构研究（2026-11-15）

取得作者`Walter0807/MotionBERT`固定提交`705d3a95354db8bdb696b3492e47a3b5537174ff`的`lib/model/DSTformer.py`、`lib/model/drop.py`及完整LICENSE，原文未改，保留在`.research/avatar-motion-model/MotionBERT`；源地址及逐文件SHA见`.research/avatar-motion-model/manifest.json`。Apache-2.0全文另存`licenses/MotionBERT-705d3a9-Apache-2.0.txt`。`scripts/avatar_motionbert_research.py`为本项目输入/CPU推理桥，采用官方点语义、归一化、翻转及严格加载约定，新增未知点隔离/二值支持/安全读取，不复制官方Halpe适配或训练框架。沿用项目内隔离PyTorch，不安装到正式App。用户随后明确同意的姿态专用Lite权重已取得：作者HF修订`370a9196aa3c89198b134c82476143b01c0fb32c`，`checkpoint/pose3d/FT_MB_lite_MB_ft_h36m_global_lite/best_epoch.bin`，64,099,897B，完整SHA`9811155371db4ca5d20f31a36a232d41012e12e1333882888a564d741861148f`；根LICENSE同为Apache-2.0，原参数不改/不训练。已做实际CPU推理和全身驱动开发对照，质量未通过、App未接入，不宣称已优化动作。权重及训练数据/未来再分发条件分别核；采用记录REF-AVATAR-028。

## KalidoKit复用与接口核查（2026-11-16）

yeemachine / KalidoKit 1.1.5，Copyright (c) 2021 yeemachine，MIT。完整原许可保存于`licenses/kalidokit-1.1.5-MIT.txt`；未改的npm包只解包在`.research/kalidokit-20261116/package-1.1.5/`，获取清单记录官方registry、SHA512 integrity、SHA1和本机SHA256，未执行安装脚本。包归档34,747B，SHA256 `4b9e845d5a8c319891cc72f8e893afaa7f4859051b63ece6e8b8451b7f0a5312`。另只读核查[上游源码固定提交](https://github.com/yeemachine/kalidokit/tree/6437947da2f889fdf241b84745b53082f9e881a8)；不把npm构建与此提交冒称逐位等价。

`scripts/audit_kalidokit_reuse.cjs`直接调用公开分部求解器做合成数学输入核查，诊断脚本为本项目编写，未修改第三方库。许可保留不授予示例VRM角色、感知模型权重或视频的额外使用权。未下载其示例角色／MediaPipe模型、未替换当前3D视频链或接入正式App。沿REF-AVATAR-005；接口数值可调用不等于真人动作质量通过，弃用状态／输入适配及上游贡献边界见同轮复用核查文档。


## KalidoKit实际分部／逐指适配（2026-11-16后续增量）

`scripts/kalidokit_partial_adapter.cjs`采用并改写上述固定KalidoKit的`src/PoseSolver/calcArms.ts`手臂rigging与`src/HandSolver/index.ts`逐指角公式，MIT，Copyright (c) 2021 yeemachine；原完整许可继续随`licenses/kalidokit-1.1.5-MIT.txt`保留。改动为解剖左右适配、手臂不依赖未观测手点、按三点依赖计算部分指节、有限值拒绝和显式未知；未改原npm库。当前三维方向／躯干约束和VRM1骨轴／拇指映射位于本项目研究组织脚本，不把这些改动称上游原实现。五段实际驱动已运行，质量未通过，不接正式App；完整来源、修改与验证见REF-AVATAR-005本次增量。Kalidoface、kalidokit-modern、XR Animator仅资料核查，无其实现代码或发行程序被安装／复制。

## Media Chrome 4.19.4（本机参考视频控件，2026-11-16）

Mux Inc. / contributors，MIT；官方固定来源：https://github.com/muxinc/media-chrome/tree/v4.19.4 。采用未修改dist ESM index与zh-CN依赖闭包，52模块置于 `web/app/vendor/media-chrome/`，原许可证 `LICENSE`、版本与逐文件SHA清单 `manifest.json` 随存。只接本机视频，无CDN或外部媒体处理；本地适配在 `web/app/motion-player.js`，未改第三方代码。用途/验证/限制见外部资料采用记录REF-UI-MEDIA-001，不改变模型或历史媒体许可。


<!-- motionagformer-xs-20261117 -->
## MotionAGFormer-XS单权重本机研究（2026-11-17）

Soroush Mehraban、Vida Adeli、Babak Taati／TaatiTeam，作者仓库https://github.com/TaatiTeam/MotionAGFormer ，固定提交4756fd1eb7cc73f0e991f091ff2280e030ab85f3。实际17份原架构/模块/XS配置/归一化核对/README/LICENSE文件未改，源码Apache-2.0原文保留于`.research/motionagformer-xs/source/LICENSE`和`licenses/MotionAGFormer-4756fd1-Apache-2.0.txt`；逐文件来源/SHA在`.research/motionagformer-xs/sources.json`。

用户明确允许的唯一权重来自作者README Evaluation中H36M XS链接，Drive ID1Pab7cPvnWG8NOVd0nnL1iqAfYCUY4hDH；27,809,069B，小于64,000,000B上限，SHA2567abb32ea4a4bc1f675e2580f7b5aeb7c3bf9add46cfe4a770b18fb0cfcf64597。作者未发布独立校验摘要，本机SHA仅用于重复性。按作者公开评估用途本机研究使用，代码许可不自动扩展为全部权重/训练数据商业或再分发确认，不上传/打包权重。

项目自己的motionagformer_xs_research.py负责CPU严格加载、有限NumPy数字元数据allowlist与依赖桥；未修改作者架构，不执行作者训练脚本。未安装timm，仅重导出已有固定MotionBERT/drop.py标准DropPath（Ross Wightman原署名/许可保持）；XS的drop_path=0，运行模型无DropPath实例，不伪造其他依赖能力。fixed_pose_windows.py为本项目无补帧/无窗口平均的真实27帧选窗和宽度归一化适配；三维三点角/对照/导出为项目代码，二值支持与COCO派生点不同于原H36M训练输入，限制明示。实际执行已完成但角度/连续性退化，拒绝当前接法，不接App默认；不声称作者模型/论文普遍失败。具体范围见REF-KNEE-LIFT-001本轮补记、项目新报告与STUDY-motionagformer-xs-knee-20261117-v1回执。
<!-- /motionagformer-xs-20261117 -->

<!-- coco-lift-input-20261117 -->
## COCO输入转换核查（2026-11-17）

OpenMMLab MMPose v1.3.2，固定提交5408bc76f5b848cf925a0d1857899011d8c5b497，Copyright (c) OpenMMLab，Apache-2.0。原`mmpose/apis/inference_3d.py`及完整LICENSE原样保存在`.research/coco-lift-input-20261117/mmpose`，许可另存`licenses/MMPose-5408bc7-Apache-2.0.txt`。本项目`coco_lift_input.py`依公开COCO→H36M关节映射及双眼中点约定独立实现，增加当前资格/派生依赖/原点保留；只从固定源码提取转换函数做数值核对，未导入完整框架或采用其补帧函数。代理头点不是新观测头顶，原训练输入匹配与真人角准确性未通过。

Wenkang Shan等D3DP固定提交afcdd05df676452fa42cd3cf62ba9c7174c1f78d，MIT（Copyright 2022 Wenkang Shan）。README、LICENSE及四份架构/参数/示例源码仅用于原生COCO、翻转和243帧输入合同核查，原样存于`.research/coco-lift-input-20261117/D3DP`；许可另存`licenses/D3DP-afcdd05-MIT.txt`。未执行其网络、未取得权重、未移入App。具体来源/逐文件SHA见同目录sources.json；REF-KNEE-INPUT-001、REF-KNEE-LIFT-002记录实际采用与限制。两份已有权重沿原授权和许可复用，不扩张再分发权限。
<!-- /coco-lift-input-20261117 -->

## MediaPipe当前手点ROI几何移植（2026-11-20）

`src/privacy_skeleton/live_hand_roi.py`的旋转手框／扩框／坐标还原改写自Google MediaPipe commit `4a9d08e7469d839e398feb61a9f652b1998e79b6`的`modules/hand_landmark/calculators/hand_landmarks_to_rect_calculator.cc`、`calculators/util/rect_transformation_calculator.cc`、`calculators/tensor/image_to_tensor_utils.cc`、`calculators/tensor/tensors_to_landmarks_calculator.cc`及`calculators/util/world_landmark_projection_calculator.cc`，Apache-2.0。Copyright 2020 The MediaPipe Authors及各源文件版权／许可保持；Apache全文沿`licenses/mediapipe-tasks-vision-0.10.32-Apache-2.0.txt`。源代码：[固定提交](https://github.com/google-ai-edge/mediapipe/tree/4a9d08e7469d839e398feb61a9f652b1998e79b6)。本地修改为显式当前RTMW12点资格、无效返回None、像素正方形仿射矩阵及NumPy图像／world还原；无历史、Palm Detection、模型推理或手指可见性放行。14项纯几何检查不当真人质量验收；本项目整体GPLv3保持，模型／媒体／角色条件分别适用。采用与运行时来源另见`docs/现有手部模型直接ROI可行性与几何合同-20261120.md`及同一外部资料记录。

## MediaPipe真人面部／手指模块（2026-11-18）

同日半身增量：只复用这两个原包与SDK，未引入全身模型。DailyMoth-70h原视频由The Daily Moth／Meta、Rust等发布，固定7ed332b0db35884a36b73019ca29bf0755537def，CC BY-NC4.0；取官方raw_videos.tar.gz中的一个完整2021.12.7.mp4成员，当前仅本机非商业研究。原LICENSE／README／DATASETS／download_dm70原样存于data/public/face-hands-halfbody-20261118-v1/dailymoth/publisher-notices；完整来源、许可与SHA见licenses/dailymoth-halfbody-20261118.json。派生连续70.070—90.090秒、固定半身裁剪、静音、真人与角色对照及近景，署名和改动写入4成片元数据与随片说明。未下载／核验整个档案，未公开媒体。此视频的非商业条件不扩成MediaPipe商用限制。

Apache条款第2／4／6条及ASF官方GPL兼容说明已实际用于修改／转换／分发决定：保留许可、版权、适用NOTICE和修改标记；组件可纳入当前GPLv3项目，整项目仍沿原许可。没有把Google商标背书、角色资产或其他模型许可一并授权。脸手输入／像素支持／单人资格为本项目新研究适配，自有固定骨长手臂显示复用，不复制外部手语生成器。

Google MediaPipe，Face Landmarker与Hand Landmarker固定float16/1任务包，实际运行SDK复用@mediapipe/tasks-vision 0.10.32。原Apache-2.0文本保留于licenses/mediapipe-tasks-vision-0.10.32-Apache-2.0.txt；官方四份模型卡均已核许可，实际任务文件／内部TFLite／模型卡URL和SHA见licenses/mediapipe-face-hands-20261118.json。原包与SDK未改，没有将代码许可代替角色／媒体许可。

本项目face-hands-capture.mjs负责当前ROI、主体／手侧消歧和原资格交集；capture-avatar-driver.js负责实际morph、手掌方向和指骨重定向；均为独立适配，未复制Google示例应用或其他驱动公式。VRM0／1坐标共轭依据既有VRM Consortium规范，自写适配与合同测试。实际三段213帧推理及角色驱动完成，脸手深度／可见性／准确率和全身实时未通过独立验收，未接正式App。

hinzka Female角色沿licenses/avatar-hinzka-perfect-sync-20261118.json与REF-AVATAR-039，现用于真人脸手渲染；作者README与旧内嵌再分发字段差异保留，限本机研究，原件未改。UTD-MHAD及Neil Sweeney / CC BY3.0原视频沿既有授权，署名随交付保存，未扩大公开发布范围。
