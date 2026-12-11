import { describe, expect, it } from 'vitest'
import { hostUiRequirementSatisfied, TOOL_BRIDGE_UI_VERSION } from './trust'

/**
 * T1 · D-A 宿主版本要求校验（狼哥 2026-12-11 15:10 口径定版）：
 * - 默认 = **最低要求**（floor）：工具 2.0.0 要求应用 ≥2.2.0，应用升 4.0.0 照样可用；
 *   工具升级到 3.0.0 也只是重新声明自己的 floor，与工具自身版本号无关。
 * - 可选范围：声明了范围（如 '>=2.2.0 <4.0.0' 只适配 2.x~3.x）才按范围拦高版本。
 */
describe('hostUiRequirementSatisfied（requiresHost.ui 最低要求 / 可选范围）', () => {
  it('floor 低于宿主版本 → 放行', () => {
    expect(hostUiRequirementSatisfied('>=1.0.0', '1.2.0')).toBe(true)
    expect(hostUiRequirementSatisfied('>=2.2.0', '4.0.0')).toBe(true)
    expect(hostUiRequirementSatisfied('2.2.0', '2.2.1')).toBe(true)
  })

  it('floor 等于宿主版本 → 放行（最低要求语义）', () => {
    expect(hostUiRequirementSatisfied('>=2.2.0', '2.2.0')).toBe(true)
    expect(hostUiRequirementSatisfied('2.2.0', '2.2.0')).toBe(true)
    expect(hostUiRequirementSatisfied('^2.2', '2.2.0')).toBe(true)
  })

  it('floor 高于宿主版本 → 拦截', () => {
    expect(hostUiRequirementSatisfied('>=2.3.0', '2.2.0')).toBe(false)
    expect(hostUiRequirementSatisfied('3.0.0', '2.9.9')).toBe(false)
    expect(hostUiRequirementSatisfied('^2.3', '2.2.0')).toBe(false)
  })

  it('声明范围 → 按范围 AND 拦截（只适配 2.x~3.x 时 4.0.0 不放行）', () => {
    expect(hostUiRequirementSatisfied('>=2.2.0 <4.0.0', '2.2.0')).toBe(true)
    expect(hostUiRequirementSatisfied('>=2.2.0 <4.0.0', '3.9.9')).toBe(true)
    expect(hostUiRequirementSatisfied('>=2.2.0 <4.0.0', '4.0.0')).toBe(false)
    expect(hostUiRequirementSatisfied('>=2.2.0 <4.0.0', '2.1.9')).toBe(false)
    expect(hostUiRequirementSatisfied('>2.0.0 <=2.5.1', '2.5.1')).toBe(true)
    expect(hostUiRequirementSatisfied('>2.0.0 <=2.5.1', '2.5.2')).toBe(false)
  })

  it('格式非法 → fail-closed 拦截（validateToolPackage 在安装前会把格式关住）', () => {
    expect(hostUiRequirementSatisfied('latest', '1.0.0')).toBe(false)
    expect(hostUiRequirementSatisfied('', '1.0.0')).toBe(false)
    expect(hostUiRequirementSatisfied('*.*', '1.0.0')).toBe(false)
    expect(hostUiRequirementSatisfied('>=2.2.0 <4.0.0', '')).toBe(false)
  })

  it('宿主桥版本常量已定义（window.SSHK.bridgeVersion 特性探测用，非安装校验锚点）', () => {
    expect(TOOL_BRIDGE_UI_VERSION).toMatch(/^\d+\.\d+\.\d+$/)
  })
})
