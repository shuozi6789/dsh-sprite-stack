# dsh-sprite-stack

**Sprite Stacking for DeepSeek Harness** — 把四张正交像素视图（顶 / 侧 / 前 / 后）雕刻成可 360° 旋转的伪 3D 切片。2D 像素游戏不用 3D 建模，也能得到能转台的素材。

> 作者：**shuozi6789**
> 切片与雕刻管线基于 [danielwh2/sprite-stacking](https://github.com/danielwh2/sprite-stacking)（MIT，Copyright © 2026 Daniel White）；本仓库新增 DSH 插件封装、`sprite_stack` Host 工具、设置页 UI 与《像素契约》规范整合。

## 它是什么

一个 DSH（DeepSeek Harness）插件，三合一：

| 能力 | 说明 |
|---|---|
| **Host 工具 `sprite_stack`** | Agent 直接调用：四视图 PNG → 切片条 + `check.png` + 360° `viewer.html` |
| **运行时 Skill `sprite-stacking`** | 完整工作流：4 视图门禁 → 雕刻 → 引擎接入 + 60 行 Lessons |
| **设置页 UI** | 设置 → 插件 → Sprite Stacking：填路径、调层数、生成并预览 |

## 预览

![check](docs/preview.png)

`check.png` 一次给出：4 视图提取、8 角度 360° 扫描、1:1 明暗交付尺寸、爆炸图。

## 安装

```bash
git clone https://github.com/shuozi6789/dsh-sprite-stack.git
```

DSH profile 的 `package.json` 指向克隆目录：

```json
{
  "dependencies": {
    "@local/dsh-sprite-stack": "file:C:/path/to/dsh-sprite-stack"
  },
  "dsh": {
    "profile": {
      "bundles": ["@local/dsh-sprite-stack"]
    }
  }
}
```

```bash
pnpm install
# 在插件管理里启用 include:sprite-stack
```

（Windows 路径用正斜杠；`file:` 指向 clone 下来的仓库根目录。）

Python 3 + Pillow + NumPy 由 DSH 自带运行时提供；也可在 `cordis.patch.yml` 里用 `pythonPath` 指定。

## 使用

对 agent 说：

- “用 sprite_stack 把 views.png 切成 36 层”
- “给这张四视图做一个 360° 转台”
- “sprite stack 这辆车，导出 16 方向”

或在 GUI：**设置 → 插件 → Sprite Stacking**。

## 像素契约（AI 素材硬规范）

AI 输出是素材假设，不是游戏资产。生成前锁死：

- **视角**：一个投影用到底（纯俯视 / 2:1 等距 / 正交侧视），禁止混用消失点或 3/4 视角
- **网格**：一个基准格整数倍；禁抗锯齿、亚像素、渐变、软边
- **调色**：一套共享索引调色板，3–4 阶 hue-shifted 色阶
- **光照**：全项目一个太阳方向；要实时光照就出 `--normals` 法线条
- **验收**：`check.png` + 360° 转台 + 1:1 交付尺寸，全过才算资产

完整十八条硬规则见 [`skill/PIXEL-SPEC.md`](skill/PIXEL-SPEC.md)。

## 技术实现

- **Host**：`ctx.tools.register` 注册工具；`ctx.skills.register` 注册运行时 skill；`ctx.webServer.register` 提供 `/api/sprite-stack/*` 路由
- **Client**：`window.__ModuleLoader__.load({ id, factory })` 模块入口；`ctx.slots.inject('settings.plugins.tab')` 挂载设置页面板
- **切片**：Python 3 + Pillow + NumPy（插件自动探测 DSH 自带运行时）
- **工具输出**：`status` / `slicesPath` / `checkPath` / `viewerPath` / `sliceCount` / `width` / `height`

## 与上游的关系

- `skill/scripts/views_to_slices.py`、`skill/scripts/articulate.py`、`skill/scripts/viewer.html`、`skill/references/engines.md` 来自 [danielwh2/sprite-stacking](https://github.com/danielwh2/sprite-stacking)，MIT 许可，版权归 **Daniel White**。
- 本仓库的 **DSH Host/Client 封装、`sprite_stack` 工具、设置页 UI、`PIXEL-SPEC.md` 整合** 由 **shuozi6789** 完成。
- 两份版权声明都保留在 [LICENSE](LICENSE)。

## License

MIT — 见 [LICENSE](LICENSE)。
