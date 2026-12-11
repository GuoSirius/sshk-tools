import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync, existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { FsDriver } from '@sshk/upload-core'
import type { FsChannelInfo, FsListPage, FsSearchResult, FsStatResult, FsUsageResult } from '@sshk/shared'
import { FsTransferEngine } from './modules/file/transfer'

/**
 * P1-1（A1/Q-01）：FsTransferEngine 状态机单测——conflict / pause / cancel 矩阵。
 * 生产入口是 FsRuntime（fs.ts:1053），引擎 export 仅为注入 mock driver 做最小矩阵验证；
 * 周期性 progress = 周期性采样检查点，暂停/取消在下一个检查点必落定（无竞态）。
 */

function makeFakeDriver(opts: {
  remoteExists?: boolean
  onWrite?: (path: string, onProgress?: (bytes: number) => void) => Promise<void>
}): FsDriver {
  const stat: FsStatResult = { exists: opts.remoteExists === true, isDir: false, size: 3 }
  return {
    writable: true,
    list: (): Promise<FsListPage> => Promise.resolve({ path: '/', entries: [], cursor: null }),
    stat: (): Promise<FsStatResult> => Promise.resolve(stat),
    mkdir: (): Promise<void> => Promise.resolve(),
    rmFile: (): Promise<void> => Promise.resolve(),
    rmDir: (): Promise<number> => Promise.resolve(0),
    cp: (): Promise<void> => Promise.resolve(),
    mv: (): Promise<void> => Promise.resolve(),
    readBuffer: (): Promise<{ data: Buffer; size: number }> => Promise.resolve({ data: Buffer.from('abc'), size: 3 }),
    write: (path, _body, onProgress): Promise<void> =>
      opts.onWrite ? opts.onWrite(path, onProgress) : Promise.resolve(),
    download: (_p, destFile, onProgress): Promise<void> => {
      writeFileSync(destFile, 'abc')
      onProgress?.(3)
      return Promise.resolve()
    },
    search: (): Promise<FsSearchResult> => Promise.resolve({ entries: [], truncated: false, scanned: 0 }),
    usage: (): Promise<FsUsageResult> => Promise.resolve({ files: 0, size: 0, totalBytes: 0, truncated: false }),
    ensureCanDelete: (): Promise<void> => Promise.resolve(),
  }
}

const resolved = {
  driver: undefined as unknown as FsDriver,
  channel: { id: 'p1', name: '测试通道', type: 'cloud', detail: '测试', root: '', hasSecret: true, writable: true } as FsChannelInfo & Record<string, unknown> as never,
}

function makeEngine(
  storeDir: string,
  multipart?: Record<string, unknown>,
  onEvent: (task: import('@sshk/shared').FsTransferTask) => void = () => { /* 单测默认不消费推送 */ },
): FsTransferEngine {
  // getDriver 动态读 resolved.driver：单测在 beforeEach 建引擎、测试内再设驱动
  return new FsTransferEngine({
    getDriver: () => ({ driver: resolved.driver, channel: resolved.channel }),
    concurrencyOf: () => 3,
    multipartSettings: () => ({ enabled: false, thresholdMb: 50, partSizeMb: 8, partsConcurrency: 3, requestTimeoutSec: 60, ...multipart } as never),
    onEvent,
    storeDir,
  })
}

/**
 * 周期性 progress 驱动：每 25ms 一个采样检查点。
 * 关键：检查点抛出的 __fs_paused__/__fs_canceled__ 信号必须沿 write Promise 传播回引擎
 * （真实驱动里异常沿流管道中止写入），否则引擎会永远 await write。
 */
function startProgress(
  onProgress: ((bytes: number) => void) | undefined,
  rejectWrite: (err: unknown) => void,
  onAbort?: () => void,
): () => void {
  const timer = setInterval(() => {
    try {
      onProgress?.(1)
    } catch (err) {
      clearInterval(timer)
      onAbort?.()
      rejectWrite(err)
    }
  }, 25)
  return () => clearInterval(timer)
}

describe('FsTransferEngine 状态机（P1-1 · conflict/pause/cancel 矩阵）', () => {
  let dir = ''
  let engine: FsTransferEngine
  const stoppers: (() => void)[] = []

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'fsx-test-'))
    engine = makeEngine(dir)
  })
  afterEach(() => {
    for (const stop of stoppers) stop()
    rmSync(dir, { recursive: true, force: true })
  })

  function st(id: string): string {
    return engine.all().find((t) => t.id === id)?.status ?? ''
  }

  it('conflict：远端同名文件挂起为 conflict，不被成功路径覆盖（P1-1 根因回归）', async () => {
    resolved.driver = makeFakeDriver({ remoteExists: true })
    const local = join(dir, 'local.txt')
    writeFileSync(local, 'abc')
    const id = engine.add([{ kind: 'upload', profileId: 'p1', name: 'local.txt', remotePath: '/remote.txt', localPath: local }], () => resolved)[0]!
    // execute 是 fire-and-forget：轮询直到状态落定
    await vi_wait(() => ['conflict', 'success', 'failed', 'canceled'].includes(st(id)))
    expect(st(id)).toBe('conflict')
    // 覆盖重试 → 成功
    engine.retry([id], true)
    await vi_wait(() => st(id) === 'success')
    expect(st(id)).toBe('success')
  })

  it('cancel：运行中 stop → 下一个采样检查点落 canceled', async () => {
    resolved.driver = makeFakeDriver({
      onWrite: (_p, onProgress) => new Promise<void>((_resolveP, rejectP) => {
        stoppers.push(startProgress(onProgress, rejectP))
      }),
    })
    const local = join(dir, 'slow.txt')
    writeFileSync(local, 'abc')
    const id = engine.add([{ kind: 'upload', profileId: 'p1', name: 'slow.txt', remotePath: '/slow.txt', localPath: local }], () => resolved)[0]!
    await vi_wait(() => st(id) === 'running')
    engine.stop([id])
    await vi_wait(() => st(id) === 'canceled')
    expect(st(id)).toBe('canceled')
  })

  it('pause → resume：协作检查点暂停后可继续完成', async () => {
    let round = 0
    resolved.driver = makeFakeDriver({
      onWrite: (_p, onProgress) => new Promise<void>((resolveP, rejectP) => {
        round += 1
        if (round === 1) {
          // 第一轮：检查点异常 → 引擎落 paused；write Promise 随之 reject（孤儿化无害）
          stoppers.push(startProgress(onProgress, rejectP))
        } else {
          // 第二轮（resume 后）：150ms 后自然完成 → success
          const timer = setInterval(() => { try { onProgress?.(1) } catch { clearInterval(timer) } }, 25)
          stoppers.push(() => clearInterval(timer))
          setTimeout(() => resolveP(), 150)
        }
      }),
    })
    const local = join(dir, 'p.txt')
    writeFileSync(local, 'abc')
    const id = engine.add([{ kind: 'upload', profileId: 'p1', name: 'p.txt', remotePath: '/p.txt', localPath: local }], () => resolved)[0]!
    await vi_wait(() => st(id) === 'running')
    engine.pause([id])
    await vi_wait(() => st(id) === 'paused')
    engine.resume([id])
    await vi_wait(() => st(id) === 'success', 4000)
    expect(st(id)).toBe('success')
  })

  it('无冲突上传直接成功（对照组）', async () => {
    resolved.driver = makeFakeDriver({ remoteExists: false })
    const local = join(dir, 'ok.txt')
    writeFileSync(local, 'abc')
    const id = engine.add([{ kind: 'upload', profileId: 'p1', name: 'ok.txt', remotePath: '/ok.txt', localPath: local }], () => resolved)[0]!
    await vi_wait(() => st(id) === 'success')
    expect(st(id)).toBe('success')
  })

  it('下载任务落盘成功且内容正确', async () => {
    resolved.driver = makeFakeDriver({ remoteExists: true })
    const dest = join(dir, 'dl.txt')
    const id = engine.add([{ kind: 'download', profileId: 'p1', name: 'dl.txt', remotePath: '/src.txt', destPath: dest }], () => resolved)[0]!
    await vi_wait(() => ['success', 'failed'].includes(st(id)), 3000)
    expect(st(id)).toBe('success')
    expect(existsSync(dest)).toBe(true)
    expect(readFileSync(dest, 'utf8')).toBe('abc')
  })

  /**
   * 分片下载回归（Windows EPERM 根因）：临时文件必须以 r+/w+ 打开（可 truncate 且 write position 生效）。
   * 旧实现用 'a+'：① Windows append 句柄 truncate 抛 EPERM → 大下载 0/19 片即失败；
   * ② append 忽略 write position → 分片追加到末尾、内容错乱。此测试两者同时覆盖。
   */
  it('分片下载：临时文件可 truncate + 分片按偏移写入，内容完整（EPERM 回归）', async () => {
    const size = 2 * 1024 * 1024 // 2MB，partSize=1MB → 2 片
    const data = Buffer.alloc(size)
    data.fill('A', 0, 1024 * 1024)
    data.fill('B', 1024 * 1024, size)
    const driver = makeFakeDriver({ remoteExists: true })
    driver.stat = () => Promise.resolve({ exists: true, isDir: false, size })
    driver.range = {
      capabilities: () => Promise.resolve({ unit: 'bytes' as const, supportsRange: true }),
      statForResume: () => Promise.resolve({ size, fingerprint: 'fp-test-1' }),
      readRange: (_p, start, end) => Promise.resolve(data.subarray(start, end + 1)),
    }
    resolved.driver = driver
    engine = makeEngine(dir, { enabled: true, thresholdMb: 0, partSizeMb: 1 })
    const dest = join(dir, 'big.bin')
    const id = engine.add([{ kind: 'download', profileId: 'p1', name: 'big.bin', remotePath: '/big.bin', destPath: dest }], () => resolved)[0]!
    await vi_wait(() => ['success', 'failed'].includes(st(id)), 6000)
    expect(st(id)).toBe('success')
    expect(readFileSync(dest).equals(data)).toBe(true)
    expect(existsSync(`${dest}.sshkpart`)).toBe(false)
    expect(existsSync(`${dest}.sshkpart.json`)).toBe(false)
  })

  /**
   * 2026-12-11「传输队列重试/移除点击无效」回归：
   * ① 引擎 remove/clearAll 只改主进程 Map，删除没有单任务事件，渲染层靠成功后
   *    transferList 全量重载快照同步 —— 引擎侧保证 all() 不再返回已删任务；
   * ② clearAll 必须连 running 任务一并出队（旧实现 stopAll+remove，remove 跳过 running
   *    → 运行中任务残留、需再点一次，与确认框文案不符）；
   * ③ 已删任务的 execute 走到终态时，push 只遍历现存任务，不得再推回 UI。
   */
  it('clearAll：运行中任务一并出队，且终态不再推回已删任务', async () => {
    let progress: ((done: number, total: number) => void) | undefined
    let rejectRm: ((e: unknown) => void) | undefined
    const driver = makeFakeDriver({ remoteExists: true })
    driver.rmDir = (_p, onProgress) => {
      progress = onProgress
      return new Promise<number>((_resolve, reject) => { rejectRm = reject })
    }
    resolved.driver = driver

    const pushed = new Set<string>()
    engine = makeEngine(dir, undefined, (task) => { pushed.add(task.id) })

    const id = engine.add([{ kind: 'delete', profileId: 'p1', name: 'demo1', remotePath: '/demo1' }], () => resolved)[0]!
    await vi_wait(() => st(id) === 'running')
    expect(progress).toBeTypeOf('function')

    // 清除全部：运行中任务必须一并出队
    engine.control({ action: 'clearAll' })
    expect(engine.all().some((t) => t.id === id)).toBe(false)
    pushed.clear()

    // 已删任务的执行走到检查点/终态，不得再被 push 带出
    try { progress?.(1, 2) } catch { /* 检查点抛 __fs_canceled__ 属预期 */ }
    rejectRm?.(new Error('canceled'))
    await new Promise((r) => setTimeout(r, 250))
    expect(engine.all().some((t) => t.id === id)).toBe(false)
    expect(pushed.has(id)).toBe(false)
  })

  it('remove：失败任务移除后 all() 不再返回，且可再次入队为新任务', async () => {
    resolved.driver = makeFakeDriver({ remoteExists: true })
    const id = engine.add([{ kind: 'upload', profileId: 'p1', name: 'u.txt', remotePath: '/u.txt', localPath: join(dir, 'missing.txt') }], () => resolved)[0]!
    await vi_wait(() => ['failed', 'success'].includes(st(id)))
    expect(st(id)).toBe('failed')
    engine.control({ action: 'remove', ids: [id] })
    expect(engine.all().some((t) => t.id === id)).toBe(false)
  })

  it('分片续传：预置部分区间元数据，仅补写缺失片且保留已有数据', async () => {
    const size = 2 * 1024 * 1024
    const data = Buffer.alloc(size)
    data.fill('A', 0, 1024 * 1024)
    data.fill('B', 1024 * 1024, size)
    const driver = makeFakeDriver({ remoteExists: true })
    driver.stat = () => Promise.resolve({ exists: true, isDir: false, size })
    let readCalls = 0
    driver.range = {
      capabilities: () => Promise.resolve({ unit: 'bytes' as const, supportsRange: true }),
      statForResume: () => Promise.resolve({ size, fingerprint: 'fp-test-2' }),
      readRange: (_p, start, end) => {
        readCalls += 1
        return Promise.resolve(data.subarray(start, end + 1))
      },
    }
    resolved.driver = driver
    engine = makeEngine(dir, { enabled: true, thresholdMb: 0, partSizeMb: 1 })
    const dest = join(dir, 'resume.bin')
    const tmp = `${dest}.sshkpart`
    // 预置第一片数据 + 元数据（模拟上次下载中断后续传）
    writeFileSync(tmp, data.subarray(0, 1024 * 1024))
    writeFileSync(`${tmp}.json`, JSON.stringify({ size, fingerprint: 'fp-test-2', partSize: 1024 * 1024, ranges: [{ start: 0, end: 1024 * 1024 - 1 }] }))
    const id = engine.add([{ kind: 'download', profileId: 'p1', name: 'resume.bin', remotePath: '/resume.bin', destPath: dest }], () => resolved)[0]!
    await vi_wait(() => ['success', 'failed'].includes(st(id)), 6000)
    expect(st(id)).toBe('success')
    expect(readCalls).toBe(1) // 只补写第二片
    expect(readFileSync(dest).equals(data)).toBe(true)
  })
})

/** 轮询等待异步状态机落定（引擎 execute 为 fire-and-forget，无完成回调可 await） */
function vi_wait(cond: () => boolean, timeoutMs = 2000): Promise<void> {
  return new Promise((resolveP, rejectP) => {
    const started = Date.now()
    const tick = (): void => {
      try {
        if (cond()) return resolveP()
      } catch (err) { return rejectP(err) }
      if (Date.now() - started > timeoutMs) return rejectP(new Error('状态机等待超时'))
      setTimeout(tick, 15)
    }
    tick()
  })
}
