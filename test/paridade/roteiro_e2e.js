#!/usr/bin/env node
// v4.23.0 — Facção com serviço parcial, na tela /sistema (Playwright + banco local, tudo pelo servidor):
//  • janela de destino: "Peça pronta" / "Serviço parcial", desmarcar operações, preço proporcional;
//  • quadro interno: saco que passou pela facção, operações da facção concluídas, "Problema da facção";
//  • kanban e romaneio mostram o serviço parcial.
//   node test/paridade/roteiro_e2e.js  (SHOT=/dir) — etapas paralelas, caminho crítico e balanceamento
process.env.TZ = 'America/Sao_Paulo';
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const pg = require('./pg_base'), criarGas = require('./gas_sim'), { cenario, executorA, chamarRpc, carregarServidor } = require('./rodar');
const { criarRelogio } = require('./relogio');
const ROOT = path.join(__dirname, '..', '..');
const SHOT = process.env.SHOT || ''; const shot = async (page, nome, sel) => { if (!SHOT) return; const el = sel ? await page.$(sel) : null; await (el || page).screenshot({ path: path.join(SHOT, nome + '.png') }); };
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? '  ✓ ' : '  ✗ ') + m); };

(async () => {
  await pg.subir();
  let browser;
  try {
    const gas = criarGas(pg); await cenario(executorA(gas, criarRelogio(Date.now() - 3600000), []));
    const html = fs.readFileSync(path.join(ROOT, 'site/sistema/index.html'), 'utf8');
    const motorJs = fs.readFileSync(path.join(ROOT, 'site/sistema/gut-motor.js'), 'utf8');
    const API = [], RPC = [], FN = []; let bancoFora = false, servidorFora = false;
    pg.psql(`update public.empresas set maquinas_dono = 5 where id = '${pg.EMP}';`);   // a parte das máquinas (no fim) testa o limite de 1
    const srv = await carregarServidor();
    const mockSb = `window.supabase={createClient(){const s={access_token:'tok-ok',user:{email:'carla@gut.com'}};
      return {auth:{async getSession(){return {data:{session:s}}},async signInWithPassword(){return {error:null}},async signOut(){},async resetPasswordForEmail(){return {error:null}}},
        storage:{from(){const S=window.__fotos||(window.__fotos={});return {async upload(p,b){S[p]=b;return {error:null}},async download(p){return S[p]?{data:S[p],error:null}:{data:null,error:{message:'não achei'}}},async remove(l){(l||[]).forEach(p=>delete S[p]);return {error:null}}}}},
        async rpc(fn,args){const r=await fetch('http://sb.local/rpc/'+fn,{method:'POST',body:JSON.stringify(args)});const j=await r.json();return r.ok?{data:j,error:null}:{data:null,error:{message:j.message,code:j.code}}},
        channel(){const c={on(){return c},subscribe(){return c}};return c},removeChannel(){}}}};`;
    browser = await chromium.launch();
    const page = await (await browser.newContext({ viewport: { width: 1366, height: 860 } })).newPage();
    const errors = [], avisos = []; page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'warning' || m.type() === 'error') avisos.push(m.text()); });
    await page.route('**/*', async r => {
      const u = r.request().url();
      if (u.startsWith('http://app.local/sistema/gut-motor.js')) return r.fulfill({ contentType: 'application/javascript', body: motorJs });
      if (u.startsWith('http://app.local/sistema/paineis-tv.js')) return r.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(path.join(ROOT, 'site/sistema/paineis-tv.js'), 'utf8') });
      if (u.startsWith('http://app.local/sistema/crachas.js')) return r.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(path.join(ROOT, 'site/sistema/crachas.js'), 'utf8') });
      if (u.startsWith('http://app.local/sistema/layout.js')) return r.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(path.join(ROOT, 'site/sistema/layout.js'), 'utf8') });
      if (u.startsWith('http://app.local/sistema/jornada.js')) return r.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(path.join(ROOT, 'site/sistema/jornada.js'), 'utf8') });
      if (u.startsWith('http://app.local/sistema/baixa.js')) return r.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(path.join(ROOT, 'site/sistema/baixa.js'), 'utf8') });
      if (u.startsWith('http://app.local/sistema/roteiro-paralelo.js')) return r.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(path.join(ROOT, 'site/sistema/roteiro-paralelo.js'), 'utf8') });
      if (u.startsWith('http://app.local/sistema/menu-principal.js')) return r.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(path.join(ROOT, 'site/sistema/menu-principal.js'), 'utf8') });
      if (u.startsWith('http://app.local/')) return r.fulfill({ contentType: 'text/html', body: html });
      if (u.startsWith('http://sb.local/rpc/')) {
        const fn = u.split('/rpc/')[1], args = JSON.parse(r.request().postData() || '{}'); RPC.push(fn);
        if (bancoFora) return r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'banco fora do ar' }) });
        try {
          return r.fulfill({ contentType: 'application/json', body: JSON.stringify(chamarRpc('gut', fn, args)) });
        } catch (e) { return r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ message: e.message.split('\n')[0], code: e.code || '' }) }); }
      }
      if (u.startsWith('https://ipjsogzbdkqprrtuquok.supabase.co/functions/v1/gut')) {
        const h = r.request().headers(), b = JSON.parse(r.request().postData() || '{}'); FN.push(b.acao);
        if (servidorFora) return r.fulfill({ status: 503, body: 'fora' });
        if (!/^Bearer tok-ok$/.test(h.authorization || '')) return r.fulfill({ status: 401, contentType: 'application/json', body: '{"msg":"Invalid JWT"}' });
        return r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(await srv.pedir(b.acao, b.args, b.meta, b.slug, b.dispositivo)) });
      }
      if (u.startsWith('https://script.google.com/')) {
        const b = JSON.parse(r.request().postData() || '{}'); API.push(b.action);
        let out; try { out = gas.api(b.action, b.args, b.meta || {}); } catch (e) { out = { __error: true, message: String(e.message || e) }; }
        return r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(out) });
      }
      if (u.includes('supabase-js')) return r.fulfill({ contentType: 'application/javascript', body: mockSb });
      if (u.includes('chart.js')) return r.fulfill({ contentType: 'application/javascript', body: 'window.Chart=function(){this.destroy=function(){};this.update=function(){}};Chart.defaults={plugins:{legend:{}}};' });
      if (u.includes('qrcode')) return r.fulfill({ contentType: 'application/javascript', body: 'window.QRCode=function(){};QRCode.CorrectLevel={M:0};' });
      return r.fulfill({ body: '' });
    });
    // leitura rápida do quadro de facções (gut_010; o banco local só carrega as migrações a partir da gut_014)
    { const m = fs.readFileSync(path.join(ROOT, 'supabase/migrations/gut_010_quadros_web.sql'), 'utf8'); const i = m.indexOf('create or replace function public.web_quadro_interno'); const j = m.indexOf('revoke all on function public.web_quadro_interno');
      pg.psql(m.slice(i, j) + '\ngrant execute on function public.web_quadro_interno(text), public.web_quadro_faccao(text) to authenticated;'); }
    await page.goto('http://app.local/sistema/'); await page.waitForTimeout(3500);
    let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('ok', m); } else { fail++; console.log('✗', m); } };
    await page.setViewportSize({ width: 1440, height: 1000 });
    // unidade: pares do grafo (A → B∥C → D)
    const pr = await page.evaluate(() => gutRoteiro.pares([{ maq: 'A', etapa: 1 }, { maq: 'B', etapa: 2 }, { maq: 'C', etapa: 2 }, { maq: 'D', etapa: 3 }]).map(([a, b]) => a.maq + b.maq).sort().join(','));
    ok(pr === 'AB,AC,BD,CD', 'etapas paralelas viram ramos que se separam e se juntam: ' + pr);
    const pr2 = await page.evaluate(() => gutRoteiro.pares([{ maq: 'A', etapa: 1 }, { maq: 'B', etapa: 2, ref: 'Costas' }, { maq: 'C', etapa: 2, ref: 'Costas' }, { maq: 'E', etapa: 2, ref: 'Frente' }, { maq: 'D', etapa: 3 }]).map(([a, b]) => a.maq + b.maq).sort().join(','));
    ok(pr2 === 'AB,AE,BC,CD,ED', 'na mesma etapa, a mesma referência segue em série: ' + pr2);

    // ficha do produto com mais operações
    const pid = await page.evaluate(() => { const c = new Map(); (STATE.cad.roteiro || []).forEach(r => c.set(r.ID_PRODUTO, (c.get(r.ID_PRODUTO) || 0) + 1)); return [...c].sort((a, b) => b[1] - a[1])[0][0]; });
    await page.evaluate(id => { openCadTab('ficha'); fichaOpen(id); }, pid); await page.waitForTimeout(1200);
    await page.evaluate(() => { const usados = new Set(STATE.ficha.rot.map(r => String(r.ID_PROCESSO))), livres = (STATE.cad.processos || []).filter(p => !usados.has(String(p.ID_PROCESSO)));
      const tempos = [42, 18, 25]; let k = 0; while (STATE.ficha.rot.length < 6) { const p = livres[k] || STATE.cad.processos[k % STATE.cad.processos.length]; STATE.ficha.rot.push({ ID_ROTEIRO: '', ETAPA: '', ID_PROCESSO: p.ID_PROCESSO, ID_MAQUINA: p.ID_MAQUINA_PADRAO || '', TEMPO_PADRAO_SEG_UN: tempos[k % 3], SEM_TEMPO_PADRAO: false, COMPONENTE_REFERENCIA: '', ID_SETOR: '', SO_INTERNO: false }); k++; }
      STATE.ficha.dirty = true; fichaRender(); }); await page.waitForTimeout(400);
    const f0 = await page.evaluate(() => ({ n: STATE.ficha.rot.length, segs: STATE.ficha.rot.map(r => r.SEM_TEMPO_PADRAO ? 0 : Number(r.TEMPO_PADRAO_SEG_UN)), th: [...document.querySelectorAll('#ficha_rot thead th')].map(x => x.textContent), ph: [...document.querySelectorAll('.rp-etapa')].map(x => x.placeholder), kpi: document.querySelector('.rp-kpis')?.innerText.replace(/\n/g, ' | ') }));
    const total = f0.segs.reduce((a, b) => a + b, 0);
    ok(f0.n >= 4 && f0.th.includes('Etapa') && f0.ph.slice(0, 4).join() === '1,2,3,4' && /Caminho crítico/.test(f0.kpi), 'ficha mostra a coluna Etapa (vazio = em sequência) e o painel do caminho crítico: ' + JSON.stringify({ n: f0.n, ph: f0.ph }));
    const lead0 = await page.evaluate(() => gutRoteiro.critico(STATE.ficha.rot.map((r, i) => ({ i, ordem: i + 1, etapa: i + 1, ref: '', seg: r.SEM_TEMPO_PADRAO ? 0 : Number(r.TEMPO_PADRAO_SEG_UN) }))).lead);
    ok(Math.abs(lead0 - total) < 0.01, 'sem paralelo, o caminho crítico é a soma de todas: ' + lead0);
    // operações 3 e 4 em paralelo (etapa 3 e 3), sem referência
    await page.evaluate(() => { STATE.ficha.rot[2].COMPONENTE_REFERENCIA = 'Sutiã • taças'; STATE.ficha.rot[3].COMPONENTE_REFERENCIA = 'Sutiã • taças'; }); // mesma referência: continua em paralelo (v4.47)
    const ets = await page.$$('.rp-etapa'); await ets[2].fill('3'); await ets[3].fill('3'); await page.waitForTimeout(300);
    const f1 = await page.evaluate(() => ({ lead: gutRoteiro.critico(STATE.ficha.rot.map((r, i, a) => ({ i, ordem: i + 1, etapa: gutRoteiro.efetivas(a, x => x.ETAPA)[i], ref: gutRoteiro.ramoDe(r.ETAPA), seg: r.SEM_TEMPO_PADRAO ? 0 : Number(r.TEMPO_PADRAO_SEG_UN) }))).lead,
      ph5: document.querySelectorAll('.rp-etapa')[4]?.placeholder, par: document.querySelectorAll('#ficha_rot tr.rp-tr-par').length, diag: document.querySelector('.rp-diag').innerText.replace(/\n/g, ' | '), ganho: [...document.querySelectorAll('.rp-kpis>div')][2].innerText.replace(/\n/g, ' | ') }));
    const esperado = total - Math.min(f0.segs[2], f0.segs[3]);
    ok(Math.abs(f1.lead - esperado) < 0.01 && f1.ph5 === '4' && f1.par === 2 && /em paralelo/.test(f1.diag) && /mais rápido/.test(f1.ganho), '4 e 4: as duas correm juntas, o caminho crítico soma só a mais longa e a próxima vira etapa 4: ' + JSON.stringify({ lead: f1.lead, esperado, ph5: f1.ph5, ganho: f1.ganho }));
    if (SHOT) { await page.evaluate(() => document.getElementById('fichaCritico').scrollIntoView()); await page.screenshot({ path: path.join(SHOT, 'caminho-critico.png') }); }
    const crit = await page.evaluate(() => [...document.querySelectorAll('.rp-et.rp-par .rp-ramo')].map(r => ({ c: r.classList.contains('rp-crit'), folga: !!r.querySelector('i') })));
    ok(crit.length === 2 && crit.filter(x => x.c).length === 1 && crit.some(x => !x.c && x.folga), 'na etapa paralela, o ramo mais longo fica em vermelho e o outro mostra a folga');
    const cam = await page.evaluate(() => [...document.querySelectorAll('.rp-tab')][0].innerText);
    const dif = Math.abs(f0.segs[2] - f0.segs[3]);
    ok(/Todos os caminhos/.test(await page.evaluate(() => document.getElementById('fichaCritico').innerText)) && /Crítico/.test(cam) && (dif < 0.01 ? /empata/.test(cam) : new RegExp('folga ' + String(Math.round(dif * 10) / 10).replace('.', ',') + ' s').test(cam)), 'lista todos os caminhos; o outro lado tem folga = diferença entre os dois (' + dif + ' s): ' + cam.replace(/\n|\t/g, ' ').slice(0, 200));
    // letras: 3a, 3a (em série no mesmo lado) e 3b (o outro lado)
    let ets2 = await page.$$('.rp-etapa'); await ets2[2].fill('3a'); await ets2[3].fill('3a'); await ets2[4].fill('3b'); await page.waitForTimeout(300);
    const lt = await page.evaluate(() => { const c = gutRoteiro.critico(STATE.ficha.rot.map((r, i, a) => ({ i, ordem: i + 1, etapa: gutRoteiro.efetivas(a, x => x.ETAPA)[i], ref: gutRoteiro.ramoDe(r.ETAPA), seg: r.SEM_TEMPO_PADRAO ? 0 : Number(r.TEMPO_PADRAO_SEG_UN) }))); return { lead: c.lead, ramos: c.g.find(e => e.etapa === 3).ramos.map(r => r.ops.length) }; });
    ok(lt.ramos.join() === '2,1' && Math.abs(lt.lead - (f0.segs[0] + f0.segs[1] + Math.max(f0.segs[2] + f0.segs[3], f0.segs[4]) + f0.segs[5])) < 0.01, '3a, 3a e 3b: o lado "a" tem duas operações em série e corre em paralelo com o "b": ' + JSON.stringify(lt));
    ets2 = await page.$$('.rp-etapa'); await ets2[2].fill('3'); await ets2[3].fill('3'); await ets2[4].fill(''); await page.waitForTimeout(300);
    // balanceamento pelo volume: quantidade, prazo e pessoas
    await page.fill('#rpQtd', '2000'); await page.fill('#rpPrazo', '1'); await page.waitForTimeout(200);
    const b1 = await page.evaluate(() => ({ kpi: document.querySelector('.rp-bal-kpis').innerText.replace(/\n/g, ' | '), postos: [...document.querySelectorAll('.rp-bal .rp-tab')[0].querySelectorAll('tbody tr')].map(t => t.innerText.replace(/\n|\t/g, ' ')), faixa: [...document.querySelectorAll('.rp-bal .rp-tab')[1].querySelectorAll('tbody tr')].map(t => t.innerText.replace(/\n|\t/g, ' ')) }));
    ok(/2\.000 pç/.test(b1.kpi) && /Pessoas necessárias/.test(b1.kpi) && b1.postos.length >= 2 && b1.postos.some(x => /dividir entre/.test(x)), '2000 pç em 1 dia: meta, pessoas, postos e a operação que precisa ser dividida: ' + JSON.stringify(b1).slice(0, 400));
    ok(b1.faixa.length >= 2 && /até 771 pç\/dia/.test(b1.faixa[0]) && /3 pessoas/.test(b1.faixa[0]), 'tabela "a partir de quantas peças": a op de 42 s faz até 771 pç/dia; para 2000 precisa de 3 pessoas: ' + b1.faixa[0]);
    await page.fill('#rpPessoas', '2'); await page.waitForTimeout(200);
    const al = await page.evaluate(() => document.querySelector('.rp-alerta')?.innerText || '');
    ok(/no máximo/.test(al) && /faltam/.test(al), 'com poucas pessoas avisa a produção máxima, o prazo real e quantas faltam: ' + al);
    await page.fill('#rpQtd', '300'); await page.fill('#rpPessoas', '10'); await page.waitForTimeout(200);
    const b2 = await page.evaluate(() => ({ al: document.querySelector('.rp-alerta')?.innerText || '', div: document.querySelectorAll('.rp-bal .rp-tab')[0].querySelectorAll('tr.rp-div').length, exp: document.querySelector('.rp-exp').innerText }));
    ok(/dão conta/.test(b2.al) && b2.div === 0 && /uma pessoa em cada operação dá conta/.test(b2.exp), 'volume pequeno: não precisa dividir nenhuma operação e as pessoas sobram: ' + b2.al);
    if (SHOT) { await page.fill('#rpQtd', '2000'); await page.fill('#rpPessoas', '4'); await page.waitForTimeout(200); await page.evaluate(() => document.querySelector('.rp-bal').scrollIntoView()); await page.screenshot({ path: path.join(SHOT, 'balanceamento-volume.png') }); }
    // salvar a ficha grava as etapas
    await page.evaluate(() => fichaSave()); await page.waitForTimeout(3000);
    const db = pg.psql(`select string_agg(e.etapa::text, ',' order by r.ordem_processo) from public.roteiro_produto r join private.roteiro_etapas e on e.empresa_id = r.empresa_id and e.id_roteiro = r.id_roteiro where r.id_produto = '${pid}' and coalesce(r.ativo::text, 'true') not in ('false', '0');`);
    ok(db.startsWith('1,2,3,3,4'), 'salvar a ficha grava as etapas no banco: ' + db);
    await page.evaluate(id => { STATE.ficha = null; gutRoteiro.ler(true).then(() => fichaOpen(id)); }, pid); await page.waitForTimeout(1500);
    const re = await page.evaluate(() => [...document.querySelectorAll('.rp-etapa')].slice(0, 5).map(x => x.value || x.placeholder).join(','));
    ok(re === '1,2,3,3,4', 'ao reabrir, a ficha mostra as etapas gravadas: ' + re);
    console.log('erros', errors.slice(0, 5)); console.log(`${pass}/${pass + fail}`); if (fail) process.exitCode = 1;
  } finally { if (browser) await browser.close(); pg.descer(true); }
})().catch(e => { console.error(e); pg.descer(true); process.exit(2); });
