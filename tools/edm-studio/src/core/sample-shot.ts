/**
 * plans/15 v7 §9.3：sample.webp 示例截图的路径规则（狼哥 2026-12-04 定稿）。
 *
 * 读取优先级：
 * - dev（SSHK_DEV）：全部取各自版本目录下的 sample.webp；
 * - build · custom：取版本目录；
 * - build · system：优先 <userData>/edm-samples/<brand>/<kind>/<family>/<ver>.webp，
 *   没有则回退版本目录（打包 assets 内只读副本）。
 * 写入（右键生成）：
 * - custom / dev·system → 版本目录内 sample.webp；build · system → <userData>/edm-samples/ 同相对路径。
 *
 * 不做过期角标（定稿）：webp 承载结构，示例数据改动一般不影响；结构变更由用户主动重新生成。
 */

export interface SampleShotSelector {
  brandCode: string
  kind: 'template' | 'fragment' | string
  familyCode: string
  /** 折叠族（族目录兼任版本目录）为 '' */
  versionDir?: string
}

/** 版本目录下 sample.webp 的绝对路径（折叠族 = 族目录本身就是版本目录） */
export function versionSampleShotPath(root: string, sel: SampleShotSelector): string {
  const dir = sel.versionDir
    ? `${sel.brandCode}/${sel.kind}/${sel.familyCode}/${sel.versionDir}`
    : `${sel.brandCode}/${sel.kind}/${sel.familyCode}`
  return `${root}/${dir}/sample.webp`
}

/** <userData>/edm-samples/ 镜像相对路径（POSIX）：brand/kind/family/<version|family>.webp */
export function sampleShotMirrorRel(sel: SampleShotSelector): string {
  const leaf = sel.versionDir || sel.familyCode
  return `${sel.brandCode}/${sel.kind}/${sel.familyCode}/${leaf}.webp`
}

export interface SampleShotPathOpts {
  source: 'system' | 'custom'
  /** SSHK_DEV（构建期注入）：dev/preview = 源码仓库运行 */
  isDev: boolean
  systemRoot: string
  customRoot: string
  /** <userData>/edm-samples 绝对路径 */
  samplesRoot: string
  sel: SampleShotSelector
}

/** 读取候选（有序，先到先得）：按定稿优先级返回「应被尝试读取」的绝对路径列表 */
export function sampleShotReadCandidates(opts: SampleShotPathOpts): string[] {
  const versionPath = versionSampleShotPath(opts.source === 'custom' ? opts.customRoot : opts.systemRoot, opts.sel)
  if (opts.source === 'custom' || opts.isDev) return [versionPath]
  return [`${opts.samplesRoot}/${sampleShotMirrorRel(opts.sel)}`, versionPath]
}

/** 写入目标（右键生成落盘位置）：custom / dev·system → 版本目录；build · system → userData 镜像 */
export function sampleShotWriteTarget(opts: SampleShotPathOpts): { abs: string; inUserData: boolean } {
  const versionPath = versionSampleShotPath(opts.source === 'custom' ? opts.customRoot : opts.systemRoot, opts.sel)
  if (opts.source === 'custom' || opts.isDev) return { abs: versionPath, inUserData: false }
  return { abs: `${opts.samplesRoot}/${sampleShotMirrorRel(opts.sel)}`, inUserData: true }
}
