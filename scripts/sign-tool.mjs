#!/usr/bin/env node
/**
 * 工具包签名（T1 单源）：node scripts/sign-tool.mjs <id> [--src <dir>]
 *
 * 私钥来源（详见 scripts/lib/signing-key.mjs，绝不入库）：
 *   env SSHK_BUILD_SIGNING_KEY > 本机 ~/.sshk/official-signing-key.pem > SSHK_BUILD_SIGNING_ROTATE=1 轮换
 *   三者都没有时执行 pnpm keys:init 初始化；换设备开发见 docs/05-release/官方签名密钥跨设备开发.md。
 *
 * T1 单源口径：签名对象 = **派生外部 manifest**（deriveExternalManifest，与 pack-tool
 * 同一函数同一结果）+ 外部分发文件（dist/ + assets/）的 name:sha256 排序清单。
 * 签名落盘 tools/<id>/SIGNATURE（两行 keyId / base64）；pack-tool 打包时把它嵌入包内
 * 并回写 manifest.package.signature（canonical 化时会剔除，不影响验签）。
 *
 * 轮换：SSHK_BUILD_SIGNING_ROTATE=1 时生成全新密钥对、落盘新私钥，并打印新公钥 PEM 与 keyId，
 *   供登记进 packages/shared/src/official-keys.json（旧公钥保留，此前签发的包继续可信）。
 */
import { sign as cryptoSign } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  MANIFEST_FILE,
  ROOT,
  SIGNATURE_FILE,
  buildSignaturePayload,
  collectExternalPackageFiles,
  deriveExternalManifest,
  resolveToolSrc,
  sha256,
} from './lib/tool-package.mjs'
import { keyIdOf, publicPemOf, resolvePrivateKey } from './lib/signing-key.mjs'

function parseArgs(argv) {
  const out = { id: null, src: null }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--src') out.src = argv[++i]
    else if (!a.startsWith('--')) out.id = a
  }
  return out
}

function main() {
  const arg = parseArgs(process.argv.slice(2))
  const src = resolveToolSrc(arg)

  // 1. 派生外部 manifest（不落盘——pack-tool 打包时按同一函数重算，签名覆盖其原文）
  const builtin = JSON.parse(readFileSync(join(src, MANIFEST_FILE), 'utf8'))
  const derived = deriveExternalManifest(builtin)
  delete derived.package?.signature
  const canonical = JSON.stringify(derived, null, 2) + '\n'

  // 2. 解析私钥（env / 本机用户级文件 / 轮换），轮换时把新公钥打印出来供登记
  const { privatePem, source, rotated } = resolvePrivateKey()
  const keyId = keyIdOf(privatePem)
  if (rotated) {
    console.log('🔄 已轮换密钥对，新私钥已落盘；请把以下公钥登记进 packages/shared/src/official-keys.json：')
    console.log('---NEW PUBLIC KEY---')
    process.stdout.write(publicPemOf(privatePem))
    console.log('---END---')
    console.log(`   keyId : ${keyId}`)
  }

  // 3. 外部分发文件哈希清单（dist/ + assets/；manifest / SIGNATURE 由 buildSignaturePayload 负责）
  const files = collectExternalPackageFiles(src, { derivedManifest: derived })
    .map((f) => ({ name: f.rel, sha256: f.content !== undefined ? sha256(Buffer.from(f.content, 'utf8')) : sha256(readFileSync(f.full)) }))
  const payload = buildSignaturePayload(canonical, files)
  const value = cryptoSign(null, Buffer.from(payload, 'utf8'), privatePem).toString('base64')

  // 4. 写 SIGNATURE 文件（两行：keyId / base64），落 tools/<id>/SIGNATURE
  writeFileSync(join(src, SIGNATURE_FILE), `${keyId}\n${value}\n`, 'utf8')

  console.log(`✅ 已签名 ${arg.id ?? src}`)
  console.log(`   源目录     : ${src}（单源派生外部 manifest）`)
  console.log(`   私钥来源   : ${source}`)
  console.log(`   keyId      : ${keyId}`)
  console.log(`   签名算法   : ed25519`)
  console.log(`   纳入哈希   : ${files.filter((f) => f.name !== MANIFEST_FILE).length} 个文件（manifest 由原文覆盖）`)

  // 公钥登记状态提示（2026-12-11 #285）：keyId 不在 official-keys.json 的包，
  // 在老版本应用上会验签失败、降级 utility（main 工具能力受限）。签名本身仍成功，
  // 这里只做醒目提示，避免换设备后闷头踩坑；根治办法是跨设备复用同一把发布私钥。
  const keysFile = join(ROOT, 'packages/shared/src/official-keys.json')
  const officialKeys = JSON.parse(readFileSync(keysFile, 'utf8'))
  const registered = officialKeys.some((k) => k.keyId === keyId)
  if (!registered) {
    console.log('')
    console.log('⚠️  警告：当前 keyId 未登记在 official-keys.json 中！')
    console.log('   老版本应用读到这个包会验签失败并降级 utility 沙箱（main 工具能力受限）。')
    console.log('   根治：跨设备复用同一把发布私钥（pnpm keys:init -- --import <pem>），保持 keyId 恒定；')
    console.log('   或把本机公钥登记进 official-keys.json 并发布新版应用（老应用仍需更新）。')
  } else {
    console.log(`   公钥登记   : ✅ 已在 official-keys.json 中（老应用可直接信任）`)
  }
  console.log(`   下一步     : node scripts/pack-tool.mjs ${arg.id ?? ''} 生成 dist-release/*.sshktool`)
}

try {
  main()
} catch (err) {
  console.error('签名失败：', err.message)
  process.exit(1)
}
