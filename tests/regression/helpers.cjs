const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')
const { createRequire } = require('node:module')

const root = path.resolve(__dirname, '../..')

function readSource(relativePath) {
  const file = relativePath === 'electron/main.ts' && process.env.LOOPMATE_MAIN_PATH
    ? process.env.LOOPMATE_MAIN_PATH
    : path.join(root, relativePath)
  return ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true)
}

function evaluate(source, context) {
  const result = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true }
  })
  return vm.runInContext(result.outputText, context, { timeout: 5000 })
}

// Compile the production declarations/IPC handler, rather than copying its logic.
// Only Electron and the encoder are replaced; file creation and cleanup use real fs.
function loadFunctions(relativePath, names, context) {
  const source = readSource(relativePath)
  for (const name of names) {
    const declaration = source.statements.find(node =>
      ts.isFunctionDeclaration(node) && node.name?.text === name)
    if (!declaration) throw new Error(`Missing production function: ${name}`)
    evaluate(declaration.getText(source).replace(/^export\s+/, ''), context)
  }
}

function loadHandler(channel, context) {
  const source = readSource('electron/main.ts')
  const statement = source.statements.find(node => {
    if (!ts.isExpressionStatement(node) || !ts.isCallExpression(node.expression)) return false
    const call = node.expression
    return call.expression.getText(source) === 'ipcMain.handle' && call.arguments[0]?.text === channel
  })
  if (!statement) throw new Error(`Missing production handler: ${channel}`)
  let handler
  context.ipcMain = { handle: (_channel, fn) => { handler = fn } }
  evaluate(statement.getText(source), context)
  return handler
}

function loadModule(relativePath, overrides = {}, cache = new Map()) {
  if (Object.hasOwn(overrides, relativePath)) return overrides[relativePath]
  if (cache.has(relativePath)) return cache.get(relativePath)
  const source = readSource(relativePath)
  const exports = {}
  cache.set(relativePath, exports)
  const nativeRequire = createRequire(path.join(root, relativePath))
  const context = vm.createContext({
    exports, module: { exports }, process, console, Buffer, Error,
    setTimeout, clearTimeout,
    require: name => {
      if (name.startsWith('.')) {
        const target = path.relative(root, path.resolve(root, path.dirname(relativePath), name))
          .split(path.sep).join('/').replace(/\.js$/, '.ts')
        return loadModule(target, overrides, cache)
      }
      return nativeRequire(name)
    }
  })
  evaluate(source.getFullText(), context)
  return exports
}

module.exports = { root, evaluate, loadFunctions, loadHandler, loadModule }
