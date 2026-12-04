// Minimal .xlsx writer: stored zip + styled cells. Styles: 0 normal, 1 header, 2 green, 3 red, 4 yellow, 5 bold
/* minimal .xlsx writer: stored zip + styled cells. Styles: 0 normal, 1 header, 2 green, 3 red, 4 yellow, 5 bold */
const CRC=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[n]=c>>>0}return t})();
const crc32=b=>{let c=0xFFFFFFFF;for(let i=0;i<b.length;i++)c=CRC[(c^b[i])&255]^(c>>>8);return (c^0xFFFFFFFF)>>>0};
function zip(files){const enc=new TextEncoder(),parts=[],cd=[];let off=0;
  for(const [name,str] of files){const n=enc.encode(name),d=enc.encode(str),crc=crc32(d);
    const h=new DataView(new ArrayBuffer(30));h.setUint32(0,0x04034b50,true);h.setUint16(4,20,true);h.setUint16(6,0x0800,true);h.setUint16(12,33,true);h.setUint32(14,crc,true);h.setUint32(18,d.length,true);h.setUint32(22,d.length,true);h.setUint16(26,n.length,true);
    parts.push(new Uint8Array(h.buffer),n,d);
    const c=new DataView(new ArrayBuffer(46));c.setUint32(0,0x02014b50,true);c.setUint16(4,20,true);c.setUint16(6,20,true);c.setUint16(8,0x0800,true);c.setUint16(14,33,true);c.setUint32(16,crc,true);c.setUint32(20,d.length,true);c.setUint32(24,d.length,true);c.setUint16(28,n.length,true);c.setUint32(42,off,true);
    cd.push(new Uint8Array(c.buffer),n);off+=30+n.length+d.length}
  const size=cd.reduce((a,b)=>a+b.length,0),e=new DataView(new ArrayBuffer(22));
  e.setUint32(0,0x06054b50,true);e.setUint16(8,files.length,true);e.setUint16(10,files.length,true);e.setUint32(12,size,true);e.setUint32(16,off,true);
  return new Blob([...parts,...cd,new Uint8Array(e.buffer)])}
const xe=s=>String(s??'').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g,'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const colL=i=>{let s='';i++;while(i){const m=(i-1)%26;s=String.fromCharCode(65+m)+s;i=(i-m-1)/26}return s};
const NS='http://schemas.openxmlformats.org/spreadsheetml/2006/main',XH='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
export function xlsx(sheets){const files=[],names=[];
  sheets.forEach((sh,si)=>{const w=Math.max(1,...sh.rows.map(r=>r.length)),n=sh.rows.length;
    const wd=Array.from({length:w},(_,c)=>Math.min(50,Math.max(9,...sh.rows.slice(0,800).map(r=>String(r[c]??'').length+2))));
    const body=sh.rows.map((r,ri)=>{const s=sh.st[ri]||0,cells=[];for(let ci=0;ci<(s>1&&s<5?w:r.length);ci++){const v=r[ci]??'',ref=colL(ci)+(ri+1);
        cells.push(typeof v==='number'?`<c r="${ref}" s="${s}"><v>${v}</v></c>`:`<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${xe(v)}</t></is></c>`)}
      return `<row r="${ri+1}">${cells.join('')}</row>`}).join('');
    const af=sh.filter?`A1:${colL(w-1)}${sh.filter}`:'';
    names.push({name:sh.name.slice(0,31),af,abs:af&&`$A$1:$${colL(w-1)}$${sh.filter}`});
    files.push([`xl/worksheets/sheet${si+1}.xml`,`${XH}<worksheet xmlns="${NS}"><sheetViews><sheetView workbookViewId="0"${si?'':' tabSelected="1"'}><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${wd.map((x,i)=>`<col min="${i+1}" max="${i+1}" width="${x}" customWidth="1"/>`).join('')}</cols><sheetData>${body}</sheetData>${af?`<autoFilter ref="${af}"/>`:''}</worksheet>`])});
  const dn=names.map((s,i)=>s.af?`<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${xe(s.name.replace(/'/g,"''"))}'!${s.abs}</definedName>`:'').join('');
  const font=(x='')=>`<font>${x}<sz val="11"/><name val="Calibri"/></font>`,fill=c=>`<fill><patternFill patternType="solid"><fgColor rgb="FF${c}"/><bgColor indexed="64"/></patternFill></fill>`;
  const xf=(f,fl)=>`<xf numFmtId="0" fontId="${f}" fillId="${fl}" borderId="0" xfId="0" applyFont="1" applyFill="1"/>`;
  files.push(['xl/styles.xml',`${XH}<styleSheet xmlns="${NS}"><fonts count="5">${font()}${font('<b/>')}${font('<color rgb="FF006100"/>')}${font('<color rgb="FF9C0006"/>')}${font('<color rgb="FF9C5700"/>')}</fonts><fills count="6"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fill('D9D9D9')}${fill('C6EFCE')}${fill('FFC7CE')}${fill('FFEB9C')}</fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="6"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>${xf(1,2)}${xf(2,3)}${xf(3,4)}${xf(4,5)}${xf(1,0)}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`]);
  files.push(['xl/workbook.xml',`${XH}<workbook xmlns="${NS}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((s,i)=>`<sheet name="${xe(s.name)}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join('')}</sheets>${dn?`<definedNames>${dn}</definedNames>`:''}</workbook>`]);
  const R='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  files.push(['xl/_rels/workbook.xml.rels',`${XH}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${names.map((s,i)=>`<Relationship Id="rId${i+1}" Type="${R}/worksheet" Target="worksheets/sheet${i+1}.xml"/>`).join('')}<Relationship Id="rId${names.length+1}" Type="${R}/styles" Target="styles.xml"/></Relationships>`]);
  files.push(['_rels/.rels',`${XH}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`]);
  files.push(['[Content_Types].xml',`${XH}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${names.map((s,i)=>`<Override PartName="/xl/worksheets/sheet${i+1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`]);
  return zip(files.reverse())}

