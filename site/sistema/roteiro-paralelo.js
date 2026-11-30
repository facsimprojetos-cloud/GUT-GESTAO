/* GUT PPCP — etapas paralelas no roteiro, caminho crítico e balanceamento — v4.45
   • Etapa: operações com o mesmo número de etapa acontecem ao mesmo tempo (ex.: bolso traseiro e bolso dianteiro, etapa 4)
     e se juntam na etapa seguinte. Sem etapa gravada, vale a ordem (cada operação é uma etapa, como antes).
   • Dentro de uma etapa, operações com a mesma "Referência" (frente, costas…) seguem uma depois da outra (um ramo);
     referências diferentes (ou vazias) correm em paralelo.
   • Caminho crítico = soma, etapa por etapa, do ramo mais demorado = tempo mínimo para uma peça ficar pronta.
   Banco: gut_036 (web_roteiro_etapas_ler / web_roteiro_etapas_salvar). */
(function () {
  const $ = id => document.getElementById(id);
  const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = v => { const x = Number(String(v ?? '').replace(',', '.')); return isFinite(x) ? x : 0; };
  const web = () => typeof GUT_SB !== 'undefined' && GUT_SB && typeof GUT_EMPRESA_SLUG !== 'undefined' && GUT_EMPRESA_SLUG;
  const R = { mapa: {}, carregado: false, carregando: null, meta: 0, lote: 100 };
  const fmtS = s => { s = Math.round(num(s) * 10) / 10; if (s < 60) return `${s.toLocaleString('pt-BR')} s`; const m = s / 60; return m < 60 ? `${m.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} min` : `${Math.floor(m / 60)}h${String(Math.round(m % 60)).padStart(2, '0')}`; };
  const fmtN = v => num(v).toLocaleString('pt-BR', { maximumFractionDigits: 1 });

  async function ler(forcar) {
    if (!web()) { R.carregado = true; return R.mapa; }
    if (R.carregado && !forcar) return R.mapa;
    if (R.carregando && !forcar) return R.carregando;
    R.carregando = GUT_SB.rpc('web_roteiro_etapas_ler', { p_slug: GUT_EMPRESA_SLUG }).then(({ data, error }) => {
      R.carregando = null; R.carregado = true; if (!error && data) R.mapa = data; return R.mapa;
    }).catch(() => { R.carregando = null; R.carregado = true; return R.mapa; });
    return R.carregando;
  }
  async function salvar(idProduto, itens) {
    if (!web()) return;
    const { data, error } = await GUT_SB.rpc('web_roteiro_etapas_salvar', { p_slug: GUT_EMPRESA_SLUG, p_id_produto: String(idProduto), p_itens: JSON.stringify(itens) });
    if (error) throw new Error(error.message);
    if (data && data.etapas) R.mapa = data.etapas;
  }
  const etapaGravada = idRoteiro => { const v = idRoteiro && R.mapa[String(idRoteiro)]; return v ? Number(v) : null; };

  /* etapa efetiva de cada linha, na ordem: a digitada/gravada ou "a anterior + 1" */
  function efetivas(linhas, pega) {
    let ant = 0;
    return linhas.map(l => { const e = Math.round(num(pega(l))); const ef = e >= 1 ? e : ant + 1; ant = ef; return ef; });
  }
  /* grafo: etapas → ramos → operações. ops: {i, ordem, etapa, ref, seg, nome, maq} */
  function grafo(ops) {
    const porEt = new Map();
    ops.forEach(o => { if (!porEt.has(o.etapa)) porEt.set(o.etapa, []); porEt.get(o.etapa).push(o); });
    return [...porEt.keys()].sort((a, b) => a - b).map(et => {
      const ramos = new Map();
      porEt.get(et).sort((a, b) => a.ordem - b.ordem).forEach(o => {
        const k = o.ref ? 'R:' + String(o.ref).trim().toLowerCase() : 'O:' + o.i;
        if (!ramos.has(k)) ramos.set(k, { ref: o.ref || '', ops: [] }); ramos.get(k).ops.push(o);
      });
      const rs = [...ramos.values()].map(r => ({ ...r, seg: r.ops.reduce((t, o) => t + num(o.seg), 0) }));
      const seg = Math.max(0, ...rs.map(r => r.seg)), crit = rs.findIndex(r => r.seg === seg);
      rs.forEach((r, k) => { r.critico = k === crit; r.folga = seg - r.seg; });
      return { etapa: et, ramos: rs, seg, paralelo: rs.length > 1 };
    });
  }
  function critico(ops) {
    const g = grafo(ops), lead = g.reduce((t, e) => t + e.seg, 0), total = ops.reduce((t, o) => t + num(o.seg), 0);
    const gargalo = ops.reduce((m, o) => (!m || num(o.seg) > num(m.seg) ? o : m), null);
    const naCrit = new Set(); g.forEach(e => e.ramos.forEach(r => { if (r.critico) r.ops.forEach(o => naCrit.add(o.i)); }));
    const gargCrit = ops.filter(o => naCrit.has(o.i)).reduce((m, o) => (!m || num(o.seg) > num(m.seg) ? o : m), null);
    return { g, lead, total, economia: total - lead, gargalo, gargCrit, naCrit, paralelas: g.some(e => e.paralelo) };
  }
  /* pares de máquinas por onde a peça passa (para a matriz De-Para do Layout) */
  function pares(seq) {
    const ops = seq.map((s, i) => ({ ...s, i, ordem: s.ordem ?? i, etapa: s.etapa ?? i + 1 }));
    const g = grafo(ops), out = [];
    g.forEach(e => e.ramos.forEach(r => { for (let k = 1; k < r.ops.length; k++) out.push([r.ops[k - 1], r.ops[k]]); }));
    for (let k = 1; k < g.length; k++) g[k - 1].ramos.forEach(a => g[k].ramos.forEach(b => out.push([a.ops[a.ops.length - 1], b.ops[0]])));
    return out;
  }

  /* ---------- painel da ficha: diagrama + caminho crítico + balanceamento ---------- */
  function minutosDisp() {
    try { if (window.gutJornada) { const d = gutJornada.dados(), sem = (d.semana || []).filter(x => x.trabalha); if (sem.length) return Math.round(sem.reduce((t, x) => t + gutJornada.minutosDia(x), 0) / sem.length); } } catch (_) {}
    return 528;
  }
  function opsDaFicha(f) {
    const procs = new Map(((typeof STATE !== 'undefined' && STATE.cad && STATE.cad.processos) || []).map(p => [String(p.ID_PROCESSO), p]));
    const et = efetivas(f.rot, r => r.ETAPA);
    return f.rot.map((r, i) => ({ i, ordem: i + 1, etapa: et[i], ref: String(r.COMPONENTE_REFERENCIA || '').trim(), seg: r.SEM_TEMPO_PADRAO ? 0 : num(r.TEMPO_PADRAO_SEG_UN),
      nome: (procs.get(String(r.ID_PROCESSO)) || {}).PROCESSO || 'Operação ' + (i + 1), maq: r.ID_MAQUINA ? (typeof machineLabel === 'function' ? machineLabel(r.ID_MAQUINA) : r.ID_MAQUINA) : '' }));
  }
  function painel(f) {
    const ops = opsDaFicha(f).filter(o => o.nome);
    if (ops.length < 2) return '<div class="rp-vazio">Cadastre pelo menos duas operações para ver o caminho crítico.</div>';
    const c = critico(ops), disp = minutosDisp(), meta = R.meta > 0 ? R.meta : Math.max(1, Math.floor(disp * 60 / Math.max(1, c.gargalo ? num(c.gargalo.seg) : 1)));
    const takt = disp * 60 / meta, pessoas = Math.ceil(c.total / takt - 1e-9), lote = Math.max(1, R.lote || 100);
    const gs = c.gargalo ? num(c.gargalo.seg) : 0, ltLote = c.lead + (lote - 1) * gs;
    const acima = ops.filter(o => num(o.seg) > takt + 1e-9).sort((a, b) => b.seg - a.seg);
    const gc = c.gargCrit, novoGarg = gc ? Math.max(num(gc.seg) / 2, ...ops.filter(o => o.i !== gc.i).map(o => num(o.seg))) : gs;
    const ltNovo = c.lead - (gc ? num(gc.seg) / 2 : 0) + (lote - 1) * novoGarg;
    const diag = c.g.map((e, k) => `${k ? '<div class="rp-seta" aria-hidden="true">→</div>' : ''}<div class="rp-et${e.paralelo ? ' rp-par' : ''}"><div class="rp-et-h"><b>Etapa ${e.etapa}</b>${e.paralelo ? '<span>∥ em paralelo</span>' : ''}<em>${fmtS(e.seg)}</em></div>
      ${e.ramos.map(r => `<div class="rp-ramo${r.critico ? ' rp-crit' : ''}">${r.ref && e.paralelo ? `<small>${esc(r.ref)}</small>` : ''}${r.ops.map(o => `<div class="rp-op"><span>${esc(o.nome)}</span><b>${fmtS(o.seg)}</b></div>`).join('')}${!r.critico && r.folga > 0 ? `<i>folga ${fmtS(r.folga)}</i>` : ''}</div>`).join('')}</div>`).join('');
    return `<div class="rp-box">
      <div class="rp-kpis">
        <div><small>Caminho crítico (lead time da peça)</small><b>${fmtS(c.lead)}</b><span>tempo mínimo para uma peça ficar pronta</span></div>
        <div><small>Trabalho total</small><b>${fmtS(c.total)}</b><span>soma de todas as operações</span></div>
        <div class="${c.economia > 0 ? 'rp-bom' : ''}"><small>Ganho com o paralelo</small><b>${c.economia > 0 ? fmtS(c.economia) : '—'}</b><span>${c.economia > 0 ? `${Math.round(c.economia / c.total * 100)}% mais rápido que em fila` : 'marque etapas iguais para operações paralelas'}</span></div>
        <div class="rp-ruim"><small>Gargalo</small><b>${c.gargalo ? fmtS(c.gargalo.seg) : '—'}</b><span>${c.gargalo ? esc(c.gargalo.nome) + ' · limita a ' + fmtN(3600 / Math.max(1, gs)) + ' pç/h com 1 pessoa' : ''}</span></div>
      </div>
      <div class="rp-diag" role="img" aria-label="Diagrama das etapas com o caminho crítico em vermelho">${diag}</div>
      <div class="rp-legenda"><span class="rp-l-crit"></span> caminho crítico <span class="rp-l-ok"></span> fora do caminho crítico (tem folga)</div>
      <div class="rp-bal">
        <div class="rp-bal-h"><b>Balanceamento</b>
          <label>Meta por dia <input type="number" min="1" step="1" id="rpMeta" value="${meta}" oninput="gutRoteiro.meta(this.value)"> pç</label>
          <label>Lote de <input type="number" min="1" step="1" id="rpLote" value="${lote}" oninput="gutRoteiro.lote(this.value)"> pç</label>
          <span class="hint">${disp} min por dia (jornada de trabalho)</span></div>
        <ul class="rp-exp">
          <li><b>Ritmo (takt):</b> para fazer ${fmtN(meta)} pç em ${disp} min, sai uma peça a cada <b>${fmtS(takt)}</b>. São necessárias no mínimo <b>${pessoas} pessoa(s)</b> (trabalho total ÷ takt).</li>
          ${acima.length ? `<li><b>Operações acima do takt</b> precisam de mais de uma pessoa ou máquina: ${acima.slice(0, 5).map(o => `${esc(o.nome)} (${fmtS(o.seg)} → <b>${Math.ceil(num(o.seg) / takt - 1e-9)}</b>)`).join(', ')}.</li>` : '<li>Nenhuma operação passa do takt: com uma pessoa em cada uma, a meta é atingida.</li>'}
          <li><b>Lead time do lote de ${fmtN(lote)} pç</b> em linha, com uma pessoa por operação: caminho crítico + (${fmtN(lote)} − 1) × gargalo ≈ <b>${fmtS(ltLote)}</b>.</li>
          ${gc ? `<li><b>Onde atacar primeiro:</b> ${esc(gc.nome)} (${fmtS(gc.seg)}) é a operação mais longa do caminho crítico. Dividindo entre 2 pessoas, o lote cai para ≈ <b>${fmtS(ltNovo)}</b>${ltLote > ltNovo ? ` (${Math.round((1 - ltNovo / ltLote) * 100)}% menos)` : ''}.</li>` : ''}
          <li>Melhorar uma operação <b>fora</b> do caminho crítico não encurta o lead time: ela tem folga. Use essa folga para quem pode ajudar no caminho crítico.</li>
        </ul>
      </div></div>`;
  }
  function atualizarFicha() {
    const f = typeof STATE !== 'undefined' && STATE.ficha; const el = $('fichaCritico'); if (!f || !el) return;
    el.innerHTML = painel(f);
    const et = efetivas(f.rot, r => r.ETAPA), cont = new Map(); et.forEach(e => cont.set(e, (cont.get(e) || 0) + 1));
    document.querySelectorAll('#ficha_rot tbody tr').forEach((tr, i) => {
      const inp = tr.querySelector('.rp-etapa'); if (!inp) return;
      if (document.activeElement !== inp && !f.rot[i].ETAPA) inp.placeholder = String(et[i]);
      tr.classList.toggle('rp-tr-par', (cont.get(et[i]) || 0) > 1);
      const tag = tr.querySelector('.rp-tag'); if (tag) tag.textContent = (cont.get(et[i]) || 0) > 1 ? '∥' : '';
    });
  }
  /* depois que a ficha foi gravada pelo motor: grava a etapa de cada operação (pela ordem, já com os IDs novos) */
  async function depoisDeSalvar(idProduto, rotEnviado) {
    const rot = ((STATE.cad && STATE.cad.roteiro) || []).filter(r => String(r.ID_PRODUTO) === String(idProduto) && !['FALSE', '0', 'INATIVO'].includes(String(r.ATIVO ?? '').toUpperCase()))
      .sort((a, b) => num(a.ORDEM_PROCESSO) - num(b.ORDEM_PROCESSO));
    const et = efetivas(rotEnviado, r => r.ETAPA);
    const temParalelo = et.some((e, i) => e !== i + 1);
    const itens = rot.map((r, i) => ({ id_roteiro: r.ID_ROTEIRO, etapa: et[i] || i + 1 })).filter(x => x.id_roteiro);
    if (!temParalelo && !rot.some(r => etapaGravada(r.ID_ROTEIRO))) return;
    await salvar(idProduto, itens);
  }

  window.gutRoteiro = {
    carregado: () => R.carregado, ler, salvar, etapaGravada, efetivas, grafo, critico, pares, painel, atualizarFicha, depoisDeSalvar,
    meta(v) { R.meta = Math.max(0, Math.round(num(v))); const el = $('fichaCritico'); if (el) { const pos = document.activeElement && document.activeElement.id; atualizarFicha(); if (pos) { const x = $(pos); if (x) { x.focus(); const L = x.value.length; try { x.setSelectionRange(L, L); } catch (_) {} } } } },
    lote(v) { R.lote = Math.max(1, Math.round(num(v)) || 1); const pos = document.activeElement && document.activeElement.id; atualizarFicha(); if (pos) { const x = $(pos); if (x) { x.focus(); } } },
  };
})();
