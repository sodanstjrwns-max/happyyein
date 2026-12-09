// =============================================
// 검색 제목·설명 길이 맞춤 (2026-12-09 구조 정리)
// 화면에 보이는 문구는 건드리지 않고 <title>·<meta description>·og 에만 쓴다.
// =============================================

/** 제목이 max(65자)를 넘으면 뒤쪽 꼬리를 줄인다. 구분 기호( — | ? , ) 에서 먼저 끊고, 안 되면 낱말 경계. */
export function fitTitleTail(title: string, max = 65): string {
  const t = title.trim()
  if (t.length <= max) return t
  let best = ''
  const re = /( — | \| |\? |, )/g
  let m: RegExpExecArray | null
  while ((m = re.exec(t))) {
    const cut = (m[1] === '? ' ? t.slice(0, m.index + 1) : t.slice(0, m.index)).trim()
    if (cut.length <= max && cut.length >= 30 && cut.length > best.length) best = cut
  }
  if (best) return best
  let cut = t.slice(0, max + 1)
  cut = cut.slice(0, cut.lastIndexOf(' '))
  return cut.replace(/(\s+(in|near|at|of|for|the|and|to|with|&|—|\|))+$/i, '').replace(/[\s,—|-]+$/, '')
}

/** 설명이 max(160자)를 넘으면 문장 단위로 줄인다(마지막 문장이 넘치면 뺀다). 문장으로 못 줄이면 낱말 경계 + … */
export function fitDescMax(desc: string, max = 160, min = 80): string {
  const d = desc.replace(/\s+/g, ' ').trim()
  if (d.length <= max) return d
  // 문장 끝: . ! ? 。！？ 뒤에 공백·끝. (Dr. St. No. vs. 같은 줄임말·숫자 사이 점은 문장 끝으로 보지 않음)
  const parts: string[] = []
  let buf = ''
  for (const piece of d.split(/(?<=[.!?。！？])\s+/)) {
    buf = buf ? `${buf} ${piece}` : piece
    if (/\b(Dr|Mr|Ms|St|No|vs|approx|min|Stn)\.$/i.test(buf)) continue
    parts.push(buf)
    buf = ''
  }
  if (buf) parts.push(buf)
  let out = ''
  for (const p of parts) {
    const next = out ? `${out} ${p}` : p
    if (next.length > max) break
    out = next
  }
  if (out.length >= min) return out
  const cut = d.slice(0, max - 1)
  const sp = cut.lastIndexOf(' ')
  return (sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,·—-]+$/, '') + '…'
}
