import { describe, expect, it } from 'vitest'
import { zipSync, strToU8 } from 'fflate'
import { parseExcelImages } from './import-excel-images.js'

/** 构造最小可解析的 xlsx zip：1 个 sheet + 2 张内嵌图（横幅 row0 / 产品图 row26） */
function buildXlsx(): Uint8Array {
  const png1 = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4])
  const jpg1 = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 5, 6, 7, 8])
  return zipSync({
    'xl/workbook.xml': strToU8(
      '<?xml version="1.0"?><workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/><sheet name="Sheet2" sheetId="2" r:id="rId2"/></sheets></workbook>',
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>',
    ),
    'xl/worksheets/sheet1.xml': strToU8(
      '<worksheet><drawing r:id="rId1"/></worksheet>',
    ),
    'xl/worksheets/_rels/sheet1.xml.rels': strToU8(
      '<Relationships><Relationship Id="rId1" Target="../drawings/drawing1.xml"/></Relationships>',
    ),
    'xl/worksheets/sheet2.xml': strToU8('<worksheet/>'),
    'xl/drawings/drawing1.xml': strToU8(
      '<xdr:wsDr xmlns:xdr="a" xmlns:a="b" xmlns:r="c">' +
        '<xdr:twoCellAnchor><xdr:from><xdr:col>1</xdr:col><xdr:row>0</xdr:row></xdr:from>' +
        '<a:blip r:embed="rId1"/></xdr:twoCellAnchor>' +
        '<xdr:twoCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:row>26</xdr:row></xdr:from>' +
        '<a:blip r:embed="rId2"/></xdr:twoCellAnchor>' +
        '</xdr:wsDr>',
    ),
    'xl/drawings/_rels/drawing1.xml.rels': strToU8(
      '<Relationships><Relationship Id="rId1" Target="../media/image1.png"/><Relationship Id="rId2" Target="../media/photo1.jpg"/></Relationships>',
    ),
    'xl/media/image1.png': png1,
    'xl/media/photo1.jpg': jpg1,
  })
}

describe('parseExcelImages', () => {
  it('提取内嵌图：sheet 归属 + 锚点行列 + dataURL', () => {
    const out = parseExcelImages(buildXlsx())
    expect(out).toHaveLength(2)
    expect(out[0]).toMatchObject({ sheet: 'Sheet1', row: 0, col: 1, ext: 'png' })
    expect(out[0]!.dataUrl).toMatch(/^data:image\/png;base64,/)
    expect(out[1]).toMatchObject({ sheet: 'Sheet1', row: 26, col: 0, ext: 'jpg' })
    expect(out[1]!.dataUrl).toMatch(/^data:image\/jpeg;base64,/)
  })

  it('按锚点行排序（ drawing 内锚点顺序无关）', () => {
    const out = parseExcelImages(buildXlsx())
    expect(out.map((x) => x.row)).toEqual([0, 26])
  })

  it('同一 dataURL 重复引用去重（跨 sheet 贴同一原图）', () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 9, 9])
    const zip = zipSync({
      'xl/workbook.xml': strToU8('<workbook xmlns:r="u"><sheets><sheet name="S1" sheetId="1" r:id="rId1"/><sheet name="S2" sheetId="2" r:id="rId2"/></sheets></workbook>'),
      'xl/_rels/workbook.xml.rels': strToU8('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>'),
      'xl/worksheets/sheet1.xml': strToU8('<worksheet><drawing r:id="rIdA"/></worksheet>'),
      'xl/worksheets/sheet2.xml': strToU8('<worksheet><drawing r:id="rIdB"/></worksheet>'),
      'xl/worksheets/_rels/sheet1.xml.rels': strToU8('<Relationships><Relationship Id="rIdA" Target="../drawings/drawing1.xml"/></Relationships>'),
      'xl/worksheets/_rels/sheet2.xml.rels': strToU8('<Relationships><Relationship Id="rIdB" Target="../drawings/drawing2.xml"/></Relationships>'),
      'xl/drawings/drawing1.xml': strToU8('<xdr:wsDr><xdr:twoCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:row>2</xdr:row></xdr:from><a:blip r:embed="rId1"/></xdr:twoCellAnchor></xdr:wsDr>'),
      'xl/drawings/drawing2.xml': strToU8('<xdr:wsDr><xdr:twoCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:row>9</xdr:row></xdr:from><a:blip r:embed="rId1"/></xdr:twoCellAnchor></xdr:wsDr>'),
      'xl/drawings/_rels/drawing1.xml.rels': strToU8('<Relationships><Relationship Id="rId1" Target="../media/same.png"/></Relationships>'),
      'xl/drawings/_rels/drawing2.xml.rels': strToU8('<Relationships><Relationship Id="rId1" Target="../media/same.png"/></Relationships>'),
      'xl/media/same.png': png,
    })
    const out = parseExcelImages(zip)
    expect(out).toHaveLength(1)
    expect(out[0]!.row).toBe(2)
  })

  it('.xls / 损坏 zip 静默返回空数组', () => {
    expect(parseExcelImages(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]))).toEqual([])
    expect(parseExcelImages(strToU8('not a zip'))).toEqual([])
  })

  it('无 drawing 的 xlsx 返回空数组', () => {
    const zip = zipSync({
      'xl/workbook.xml': strToU8('<workbook><sheets><sheet name="S1" sheetId="1" r:id="rId1"/></sheets></workbook>'),
      'xl/_rels/workbook.xml.rels': strToU8('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'),
      'xl/worksheets/sheet1.xml': strToU8('<worksheet/>'),
    })
    expect(parseExcelImages(zip)).toEqual([])
  })
})
