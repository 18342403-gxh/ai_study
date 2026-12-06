/**
 * ESLint Custom Rules
 *
 * 1. no-emoji — 禁止 emoji 作为 UI 图标
 * 2. no-cross-app-import — 禁止 app 之间直接 import（只允许 @ai-study/shared）
 */

// emoji 范围
const EMOJI_REGEX = /[\p{Emoji_Presentation}\p{Extended_Pictographic}]/gu

// 从文件路径提取 app 名（apps/server/... → server）
function getAppName(filePath) {
  const match = filePath.match(/apps[\\/]([^\\/]+)[\\/]/)
  return match ? match[1] : null
}

// 允许跨 app 的包白名单（通过 pnpm workspace 或 node_modules）
const ALLOWED_CROSS_APP = new Set(['@ai-study/shared'])

module.exports = {
  rules: {
    // ── Rule 1: no-cross-app-import ──
    'no-cross-app-import': {
      meta: {
        type: 'problem',
        docs: {
          description: '禁止 app 之间直接 import（只允许 @ai-study/shared 跨 app）',
          recommended: true,
        },
        fixable: null,
        schema: [],
        messages: {
          crossAppImport:
            '[{{myApp}}] 禁止直接 import 另一个 app 的代码 ' +
            '"{{specifier}}"（目标 app: {{targetApp}}）。' +
            '请通过 @ai-study/shared 共享类型/工具，或抽成 package。',
        },
      },

      create(context) {
        const filename = context.filename || context.getFilename?.() || ''

        // 只检查 apps/ 下的源码
        const myApp = getAppName(filename)
        if (!myApp) return {}

        function checkImport(node, specifier) {
          if (!specifier || typeof specifier !== 'string') return

          if (ALLOWED_CROSS_APP.has(specifier)) return

          const crossAppMatch =
            specifier.includes('/apps/') ||
            (specifier.startsWith('@ai-study/') && !ALLOWED_CROSS_APP.has(specifier))

          if (!crossAppMatch) return

          let targetApp = '(unknown)'
          const appsMatch = specifier.match(/apps[\\/]([^\\/]+)/)
          if (appsMatch) targetApp = appsMatch[1]
          else {
            const pkgMatch = specifier.match(/@ai-study\/([^\\/]+)/)
            if (pkgMatch) targetApp = pkgMatch[1]
          }

          context.report({
            node,
            messageId: 'crossAppImport',
            data: { myApp, targetApp, specifier },
          })
        }

        return {
          ImportDeclaration(node) {
            checkImport(node, node.source.value)
          },
          CallExpression(node) {
            const callee = node.callee
            if (callee && callee.name === 'require' && node.arguments[0]) {
              checkImport(node, node.arguments[0].value)
            }
          },
          ImportExpression(node) {
            if (node.source) checkImport(node, node.source.value)
          },
        }
      },
    },

    // ── Rule 2: no-emoji ──
    'no-emoji': {
      meta: {
        type: 'problem',
        docs: {
          description: '禁止 emoji 作为 UI 图标',
          recommended: true,
        },
        fixable: null,
        schema: [],
        messages: {
          forbidden:
            '禁止使用 emoji 作为 UI 图标 "{{emoji}}"，请用 lucide-vue-next 等组件库。' +
            '如果确实需要，加注释 /* emoji 允许 */ 跳过。',
        },
      },

      create(context) {
        const filename = context.filename || context.getFilename?.() || ''

        // 只检查 .vue 和 .tsx/.jsx
        if (!/\.(vue|tsx|jsx)$/.test(filename)) return {}

        return {
          Program() {
            const sourceCode = context.sourceCode
            const source = sourceCode.text
            const lines = source.split('\n')

            for (let i = 0; i < lines.length; i++) {
              const line = lines[i]

              // 允许注释行
              if (/^\s*\/\//.test(line)) continue
              if (/^\s*\/\*/.test(line)) continue
              if (/^\s*\*(\s|$)/.test(line)) continue
              if (/^\s*\*\//.test(line)) continue

              // 跳过代码块 / prompt 模板（长行）
              if (line.length > 100) continue

              if (!EMOJI_REGEX.test(line)) continue

              const commentIdx = line.search(/(\/\/|\/\*|\*\/)/)
              if (commentIdx !== -1) {
                const beforeComment = line.substring(0, commentIdx)
                if (!EMOJI_REGEX.test(beforeComment)) continue
              }

              const prevLine = lines[i - 1] || ''
              const nextLine = lines[i + 1] || ''
              if (
                line.includes('emoji 允许') ||
                prevLine.includes('emoji 允许') ||
                nextLine.includes('emoji 允许') ||
                line.includes('allow-emoji') ||
                prevLine.includes('allow-emoji')
              ) continue

              const match = line.match(EMOJI_REGEX)
              const emoji = match ? match[0] : 'emoji'

              context.report({
                loc: { line: i + 1, column: 0, endColumn: line.length },
                messageId: 'forbidden',
                data: { emoji },
              })
            }
          },
        }
      },
    },

    // ── Rule 3: no-relative-import-without-js ──
    'no-relative-import-without-js': {
      meta: {
        type: 'problem',
        docs: {
          description: 'server 的相对 import 必须带 .js 后缀',
          recommended: true,
        },
        fixable: 'code',
        schema: [],
        messages: {
          missingExt:
            '相对 import "{{specifier}}" 缺少 .js 后缀。ESM 运行时不会自动补后缀，' +
            '容器启动会报 ERR_MODULE_NOT_FOUND。请改为 "{{fixed}}"。',
        },
      },

      create(context) {
        const filename = (context.filename || '').replace(/\\/g, '/')

        // 只约束 Node ESM 运行时：apps/server（generator 走 Vite，shared 走 tsup）
        if (!/(^|\/)apps\/server\//.test(filename)) return {}

        function check(node, specifier) {
          if (typeof specifier !== 'string') return
          if (!specifier.startsWith('./') && !specifier.startsWith('../')) return
          // 已知扩展名直接放行
          if (/\.(js|mjs|cjs|json|css|node)$/.test(specifier)) return
          // 类型导入在编译期被擦除，运行时不解析
          if (node.importKind === 'type' || node.exportKind === 'type') return

          context.report({
            node,
            messageId: 'missingExt',
            data: {
              specifier,
              fixed: `${specifier}.js`,
            },
            fix(fixer) {
              // 只对普通字符串字面量做自动修复，避免破坏模板字符串
              if (!node.source || node.source.type !== 'Literal') return null
              const raw = context.sourceCode.getText(node.source)
              const quote = raw.startsWith("'") ? "'" : '"'
              return fixer.replaceText(node.source, `${quote}${specifier}.js${quote}`)
            },
          })
        }

        return {
          ImportDeclaration: (node) => check(node, node.source.value),
          ExportNamedDeclaration: (node) => node.source && check(node, node.source.value),
          ExportAllDeclaration: (node) => check(node, node.source.value),
          ImportExpression: (node) => check(node, node.source.value),
        }
      },
    },

    // ── Rule 4: no-routes-direct-db ──
    'no-routes-direct-db': {
      meta: {
        type: 'problem',
        docs: {
          description: 'routes 层禁止直接访问数据库，必须经 services 层',
          recommended: true,
        },
        fixable: null,
        schema: [],
        messages: {
          directDb:
            'routes 层禁止直接访问数据库（"{{specifier}}"）。' +
            '请把查询逻辑移到 services/ 下对应模块，routes 只负责 HTTP 出入参与参数校验。',
        },
      },

      create(context) {
        const filename = (context.filename || '').replace(/\\/g, '/')

        if (!/\/apps\/server\/src\/routes\//.test(filename)) return {}

        function check(node, specifier) {
          if (typeof specifier !== 'string') return

          const normalized = specifier.replace(/\\/g, '/')
          // 匹配 ../db、../db/index.js、../../db/xxx.js、../db.js
          const hitsDb =
            /(^|\/)db(\/|$)/.test(normalized) || /(^|\/)db\.js$/.test(normalized)
          if (!hitsDb) return

          context.report({
            node,
            messageId: 'directDb',
            data: { specifier },
          })
        }

        return {
          ImportDeclaration: (node) => check(node, node.source.value),
          ImportExpression: (node) => check(node, node.source.value),
          CallExpression: (node) => {
            if (node.callee && node.callee.name === 'require') {
              check(node, node.arguments[0] && node.arguments[0].value)
            }
          },
        }
      },
    },
  },
}
