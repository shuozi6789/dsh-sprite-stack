/**
 * sprite-stack — DSH Client 插件（浏览器半侧）。
 *
 * 在「设置 → 插件」里挂一个 Sprite Stacking 页面：
 *   - 输入四视图 PNG 路径与切片数，调用 Host 路由 /api/sprite-stack/carve
 *   - 预览 slices.png 与 check.png
 *   - 展示 18 条像素契约速查
 *
 * 入口格式与 DSH Client 模块系统一致：window.__ModuleLoader__.load({ id, factory })。
 * 所有 UI 文本使用中文；注册失败只记日志，绝不让 GUI boot 失败。
 */

window.__ModuleLoader__.load({
  id: '@local/dsh-sprite-stack',
  factory: (require) => {
    const module = { exports: {} }
    const exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })
    const react = require('react')
    const h = react.createElement

    const API = {
      carve: 'api/sprite-stack/carve',
      file: 'api/sprite-stack/file',
    }

    const INPUT_STYLE = {
      width: '100%',
      boxSizing: 'border-box',
      padding: '7px 9px',
      borderRadius: '8px',
      border: '1px solid rgba(128, 128, 128, 0.35)',
      background: 'rgba(128, 128, 128, 0.08)',
      color: 'inherit',
      fontSize: '13px',
      outline: 'none',
    }

    const BUTTON_STYLE = {
      padding: '8px 16px',
      borderRadius: '8px',
      border: '1px solid rgba(96, 165, 250, 0.55)',
      background: 'rgba(59, 130, 246, 0.16)',
      color: 'inherit',
      fontSize: '13px',
      cursor: 'pointer',
    }

    const CARD_STYLE = {
      border: '1px solid rgba(128, 128, 128, 0.25)',
      borderRadius: '10px',
      padding: '10px',
      background: 'rgba(128, 128, 128, 0.05)',
    }

    const IMAGE_STYLE = {
      maxWidth: '100%',
      imageRendering: 'pixelated',
      borderRadius: '6px',
      display: 'block',
    }

    const CHECKS = [
      '视角：全项目一个投影，禁止混用消失点 / 3/4 视角',
      '网格：基准格整数倍；禁抗锯齿、亚像素、渐变、软边',
      '调色：共享索引调色板，3-4 阶 hue-shifted 色阶',
      '光照：全项目一个太阳方向；需要实时光照就出法线条',
      '验收：check.png + 360° 转台 + 1:1 交付尺寸，全过才算资产',
    ]

    /**
     * 设置页里的 Sprite Stacking 面板。
     */
    function SpriteStackPanel() {
      const [sheet, setSheet] = react.useState('')
      const [slices, setSlices] = react.useState('36')
      const [round, setRound] = react.useState(false)
      const [busy, setBusy] = react.useState(false)
      const [error, setError] = react.useState('')
      const [result, setResult] = react.useState(null)
      const [slicesUrl, setSlicesUrl] = react.useState('')
      const [checkUrl, setCheckUrl] = react.useState('')
      const slicesRef = react.useRef('')
      const checkRef = react.useRef('')

      react.useEffect(() => () => {
        if (slicesRef.current !== '') URL.revokeObjectURL(slicesRef.current)
        if (checkRef.current !== '') URL.revokeObjectURL(checkRef.current)
      }, [])

      async function loadImage(path, reference, setter) {
        const response = await fetch(API.file + '?path=' + encodeURIComponent(path))
        if (!response.ok) throw new Error('预览加载失败：HTTP ' + response.status)
        const blob = await response.blob()
        if (reference.current !== '') URL.revokeObjectURL(reference.current)
        reference.current = URL.createObjectURL(blob)
        setter(reference.current)
      }

      async function run() {
        setBusy(true)
        setError('')
        try {
          const response = await fetch(API.carve + '?ts=' + Date.now(), {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              sheet: sheet.trim(),
              slices: Number(slices) || 36,
              round,
            }),
          })
          const data = await response.json()
          if (data.status !== 'completed') {
            throw new Error(data.error || '雕刻失败：请检查 PNG 路径与四视图布局')
          }
          setResult(data)
          if (typeof data.checkPath === 'string' && data.checkPath !== '') {
            await loadImage(data.checkPath, checkRef, setCheckUrl)
          }
          if (typeof data.slicesPath === 'string' && data.slicesPath !== '') {
            await loadImage(data.slicesPath, slicesRef, setSlicesUrl)
          }
        } catch (failure) {
          setError(String(failure && failure.message ? failure.message : failure))
        } finally {
          setBusy(false)
        }
      }

      return h('div', {
        style: {
          padding: '16px',
          display: 'flex',
          flexDirection: 'column',
          gap: '14px',
          maxWidth: '880px',
          lineHeight: 1.5,
        },
      },
        h('div', null,
          h('h2', { style: { margin: '0 0 4px', fontSize: '17px' } }, 'Sprite Stacking'),
          h('p', { style: { margin: 0, opacity: 0.75, fontSize: '13px' } },
            '把四张正交像素视图（TOP / SIDE / FRONT / BACK）雕刻成可 360° 旋转的伪 3D 切片。'
            + 'AI 生成的只是素材假设：看过 check.png 与 360° 转台，才算资产。'),
        ),
        h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'flex-end' } },
          h('label', { style: { display: 'flex', flexDirection: 'column', gap: '4px', flex: '1 1 320px', fontSize: '12px' } },
            '四视图 PNG 路径',
            h('input', {
              value: sheet,
              onChange: (event) => setSheet(event.target.value),
              placeholder: 'F:/游戏制作/demo/views.png',
              style: INPUT_STYLE,
            }),
          ),
          h('label', { style: { display: 'flex', flexDirection: 'column', gap: '4px', width: '110px', fontSize: '12px' } },
            '切片数',
            h('input', {
              type: 'number',
              min: 0,
              max: 96,
              value: slices,
              onChange: (event) => setSlices(event.target.value),
              style: INPUT_STYLE,
            }),
          ),
          h('label', { style: { display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', paddingBottom: '9px' } },
            h('input', {
              type: 'checkbox',
              checked: round,
              onChange: (event) => setRound(event.target.checked),
            }),
            '圆角物体',
          ),
          h('button', {
            onClick: run,
            disabled: busy || sheet.trim() === '',
            style: { ...BUTTON_STYLE, opacity: busy || sheet.trim() === '' ? 0.55 : 1 },
          }, busy ? '雕刻中…' : '生成切片'),
        ),
        error !== ''
          ? h('div', { style: { color: '#f87171', fontSize: '12px', whiteSpace: 'pre-wrap' } }, error)
          : null,
        result !== null
          ? h('div', { style: { display: 'flex', gap: '14px', flexWrap: 'wrap' } },
            slicesUrl !== ''
              ? h('figure', { style: { ...CARD_STYLE, margin: 0, flex: '1 1 260px' } },
                h('figcaption', { style: { fontSize: '12px', opacity: 0.75, marginBottom: '6px' } },
                  '切片条：' + String(result.sliceCount ?? '?') + ' 层 · ' + String(result.width ?? '?') + '×' + String(result.height ?? '?')),
                h('img', { src: slicesUrl, alt: 'slices', style: IMAGE_STYLE }),
              )
              : null,
            checkUrl !== ''
              ? h('figure', { style: { ...CARD_STYLE, margin: 0, flex: '2 1 420px' } },
                h('figcaption', { style: { fontSize: '12px', opacity: 0.75, marginBottom: '6px' } },
                  'check.png：4 视图 + 8 角度扫描 + 1:1 交付尺寸 + 爆炸图'),
                h('img', { src: checkUrl, alt: 'check', style: IMAGE_STYLE }),
              )
              : null,
          )
          : null,
        result !== null && typeof result.viewerPath === 'string'
          ? h('div', { style: { fontSize: '12px', opacity: 0.8, wordBreak: 'break-all' } },
            '360° 转台：' + result.viewerPath + '（用浏览器打开）')
          : null,
        h('details', { style: { ...CARD_STYLE } },
          h('summary', { style: { cursor: 'pointer', fontSize: '13px', fontWeight: 600 } },
            '像素契约速查（18 条硬规则的 5 条主线）'),
          h('ul', { style: { fontSize: '12px', lineHeight: 1.8, opacity: 0.85, margin: '8px 0 0', paddingLeft: '18px' } },
            CHECKS.map((line) => h('li', { key: line }, line)),
          ),
        ),
      )
    }

    /** 所需 Client 服务。 */
    const inject = ['slots']

    /**
     * 挂载设置页面板。注册失败只记日志，不能让 GUI boot 失败。
     *
     * @param {object} ctx - Client root context.
     */
    function apply(ctx) {
      try {
        ctx.slots.inject('settings.plugins.tab', () => ctx.slots.register({
          name: 'settings.plugins.tab',
          id: 'sprite-stack',
          order: 300,
          label: () => 'Sprite Stacking',
        }, SpriteStackPanel))
      } catch (error) {
        console.warn('[sprite-stack] settings panel registration failed:', error)
      }
    }

    exports.apply = apply
    exports.inject = inject
    return module.exports
  },
})
