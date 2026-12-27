import { spawn } from 'node:child_process'

// A watchdog must settle independently of exit/close: a stuck process or inherited
// pipe must never keep the panel's HTTP request pending forever.
export function runE2eProcess({ executable, args, cwd, env, timeoutMs }, dependencies = {}) {
  const launch = dependencies.spawn ?? spawn
  const platform = dependencies.platform ?? process.platform
  return new Promise((resolve) => {
    let child
    let timer
    let drainTimer
    let settled = false
    let stdout = ''
    let stderr = ''
    const finish = (result) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      clearTimeout(drainTimer)
      child?.stdout?.destroy()
      child?.stderr?.destroy()
      child?.unref()
      resolve({ stdout, stderr, ...result })
    }
    try {
      child = launch(executable, args, { cwd, env, windowsHide: true, detached: platform !== 'win32' })
    } catch (error) {
      finish({ error: String(error?.message ?? error) })
      return
    }
    child.stdout?.on('data', (chunk) => { stdout = (stdout + chunk).slice(-1_000_000) })
    child.stderr?.on('data', (chunk) => { stderr = (stderr + chunk).slice(-16_000) })
    child.once('error', (error) => finish({ error: String(error?.message ?? error) }))
    child.once('exit', (code, signal) => {
      // Give pipes a bounded opportunity to drain, without waiting on orphaned Chrome pipes.
      drainTimer = setTimeout(() => finish({ code, signal }), 200)
    })
    child.once('close', (code, signal) => finish({ code, signal }))
    timer = setTimeout(() => {
      // Suppress exit/close completion while the owned process tree is being reaped.
      child.removeAllListeners('exit')
      child.removeAllListeners('close')
      clearTimeout(drainTimer)
      const complete = (cleanupError) => finish({ timedOut: true, ...(cleanupError ? { cleanupError } : {}) })
      if (!Number.isSafeInteger(child.pid) || child.pid <= 0) {
        complete('未获取到测试进程 ID')
        return
      }
      if (platform === 'win32') {
        let killer
        const cleanupTimer = setTimeout(() => {
          killer?.kill()
          complete('终止测试进程树超时')
        }, 2000)
        const done = (error) => { clearTimeout(cleanupTimer); complete(error) }
        try {
          killer = launch('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' })
          killer.once('error', (error) => done(String(error.message ?? error)))
          killer.once('exit', (code) => done(code === 0 ? undefined : `taskkill 退出码 ${code}`))
        } catch (error) {
          done(String(error?.message ?? error))
        }
      } else {
        try { process.kill(-child.pid, 'SIGKILL'); complete() }
        catch (error) { child.kill('SIGKILL'); complete(error.code === 'ESRCH' ? undefined : String(error.message)) }
      }
    }, timeoutMs)
  })
}
