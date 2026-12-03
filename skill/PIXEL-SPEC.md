# 2D 像素游戏素材：AI 生成硬规范（可执行版）

> 来源：抖音视频观点（2026-12-03）「别再让 AI 直接生成游戏素材了，特别是 2D 像素游戏，透视和像素都得规范才行」+ sprite-stacking skill 工作流 + 行业公开规范交叉验证。
> 一句话：**AI 输出是「素材假设」，不是「游戏资产」。只有经过雕刻、360° 检验、1:1 交付尺寸验收的切片，才算资产。**

## 0. 为什么 AI 直接生成的 2D 像素素材不能用

AI 生图在三个层面「看起来像、用起来错」：

1. **透视漂移**：同一张图混用消失点 / 3/4 视角，或近大远小不一致 → 进引擎后拼贴、旋转、缩放立刻穿帮。
2. **像素漂移**：画面不在整数像素网格上，边缘半透明、混用像素密度 → 放大糊、缩小闪、相邻素材像两个游戏。
3. **资产不闭合**：光照方向、调色板、alpha 处理各图各异 → 无法与既有素材同屏。

行业同结论：[Unity 中文社区 2D 环境资产流程](https://developer.unity.cn/projects/6a9666f9edbc2a001b6d266b) 把「视角透视锁死」列为第四步；[Fable 像素项目复盘](https://juejin.cn/post/7677481658453753906) 第一条工程规则是「先定视角，美术和运动都服从视角」；[AI 精灵图生产实践](https://www.seeles.ai/resources/blogs/zh/how-we-create-ai-sprite-sheets) 要求「帧尺寸统一、二值 Alpha、1–2px 间距、2 的幂纹理」。

## 1. 十八条硬规则（逐条打勾验收）

### A. 视角（Camera）

- [ ] **A1** 全项目只有一个投影：纯俯视 / 2:1 等距 / 正交侧视，三选一，写进项目 README。
- [ ] **A2** 生成提示词包含锁定句：`strictly orthographic: zero perspective, zero tilt, zero 3/4 angle`。
- [ ] **A3** 同一张 4 视图里 TOP/SIDE/FRONT/BACK 共用同一比例尺，长度、宽度、高度逐像素一致。
- [ ] **A4** TOP 视图前指向下、SIDE 视图前指向左（若相反，雕刻时传 `--side-nose right`）。
- [ ] **A5** 视角决定运动：素材的旋转 / 位移 / 投影都服从这个视角，不做「透视快捷方式」。

### B. 像素网格（Grid）

- [ ] **B1** 定义基准格（16/32/64 px），所有素材尺寸是基准格的整数倍。
- [ ] **B2** 一个美术像素 = 一个输出像素；显示只用整数倍缩放。
- [ ] **B3** 禁止抗锯齿、亚像素定位、渐变、软边、投影、文字、网格线。
- [ ] **B4** 细部件（杆、绳、天线）至少 2px 宽，否则 360° 旋转时闪烁。
- [ ] **B5** alpha 为二值（全透明或全不透明），边缘清理掉半透明像素。

### C. 调色与光照（Palette & Light）

- [ ] **C1** 全项目共享一套索引调色板；单个素材色数有限（建议 ≤24，`--colours 24`）。
- [ ] **C2** 每个材质 3–4 阶 hue-shifted 色阶：冷暗部、饱和中间调、暖高光。
- [ ] **C3** 全项目只有一个太阳方向；不按「这张图好看」改光。
- [ ] **C4** 需要实时光照时，用 `--normals` 输出法线条，而不是把光照烘焙死。

### D. 资产闭合（Asset closure）

- [ ] **D1** 四视图的洞 / 缝隙必须通向外部，否则雕刻成实心（Lessons 表）。
- [ ] **D2** 物体在四视图中居中，否则旋转围绕包围盒中心、偏离轴心。
- [ ] **D3** 图集：每帧同尺寸、帧间留 1–2px 间距防 GPU 采样出血；纹理用 2 的幂。
- [ ] **D4** 加载时校验 `sheet.width % count === 0`，切片数变更不能静默错帧。

## 2. 验收流水线（顺序不可跳）

```
AI 生成 / PIL 手绘四视图
   ↓  8x 放大目检：方向、比例、硬边、洞
雕刻：views_to_slices.py ... --slices N --shade 0.2 --preview check.png --html viewer.html
   ↓  看 check.png：4 视图 + 8 角度扫描 + 1:1 明暗瓦片 + 爆炸图
360° 转台逐角度看：缺面 / 闪烁 / 缝隙 / 轴心漂移
   ↓  1:1 交付尺寸（如手机 390px 宽）看辨识度
合格 → 16 方向烘焙 PNG 或实时渲染 → 引擎
不合格 → 重生成或手修源视图，绝不「硬救」成品
```

## 3. 与 sprite-stacking 参数映射

| 规范 | 落地参数 / 检查 |
|---|---|
| 视角锁死 | Step 1 提示词锁定句；`--order reading`、`--side-nose`、`--top-nose` |
| 像素网格 | `--slices`（15–20 厚重 / 32–48 细节 / native 手绘）；`--bevel 1` 只削外角 |
| 调色板 | `--colours 24`（0 保留全部颜色）；`--shade 0.12–0.25` |
| 硬边 | `--bg-tol`、`--dark-thresh`；check.png 的硬边检查 |
| 细部件 | `thin_runs` 警告；Lessons「≥2px」 |
| 光照 | `--normals`、`--emissive` |
| 图集 | 加载时 `sheet.width % count === 0` |

## 4. 引擎侧对齐（素材进引擎后不糊不闪）

- **Godot 4**：Rendering → Textures → Default Texture Filter = Nearest；Viewport stretch mode = viewport + integer scale；开启 2D Pixel Snap；碰撞体对齐像素网格。
- **Unity**：Sprite Import → Filter Mode = Point (no filter)、Compression = None、Pixels Per Unit 按基准格；Camera 用 Pixel Perfect Camera 组件。
- **Web Canvas**：`imageSmoothingEnabled = false`；`image-rendering: pixelated`；canvas 尺寸与美术像素整数倍；相机坐标四舍五入到整数屏幕像素。
- **通用**：所有位移保持整数像素；旋转采样用对称中心 `(w-1)*0.5, (h-1)*0.5`。

## 5. 参考

- 抖音视频：https://v.douyin.com/Y0cox35zNTk/（2026-12-03，「别再让Ai直接生成游戏素材了」）
- [Unity 中文社区《2D 游戏环境资产生成流程 & 技巧》](https://developer.unity.cn/projects/6a9666f9edbc2a001b6d266b)
- [Fable 像素游戏复盘（L1 先定视角）](https://juejin.cn/post/7677481658453753906)
- [Seele《我们如何制作 AI 精灵图》](https://www.seeles.ai/resources/blogs/zh/how-we-create-ai-sprite-sheets)
- [Piko NPC 像素生产规范](https://github.com/dramaclaw/dramaclaw/blob/60020ed4a7449a37e56b281710837be1c1c7c2f7/docs/piko-world/default-piko-pixel-production-spec.md)
- [像素艺术游戏开发攻略（相机整数对齐）](https://www.summerengine.com/zh/blog/how-to-make-a-pixel-art-game)
- [像素画等距透视基础（2:1 法则）](https://m.163.com/dy/article/KOCBFT4E0526K8VB.html)
