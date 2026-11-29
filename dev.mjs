import { spawn } from 'node:child_process'

const children = [
  ['backend', ['node_modules/tsx/dist/cli.mjs', 'watch', 'server/index.ts']],
  ['frontend', ['node_modules/vite/bin/vite.js']]
].map(([cwd,args]) => spawn(process.execPath,args,{cwd,stdio:'inherit'}))

let stopping = false
function stop(code) {
  if (stopping) return
  stopping = true
  process.exitCode = code
  for (const child of children) child.kill()
}
for (const child of children) child.on('exit',code=>stop(code ?? 1))
process.on('SIGINT',()=>stop(0))
process.on('SIGTERM',()=>stop(0))
