-- gut_037 — Etapas paralelas: mesma etapa = sempre em paralelo; letra opcional para ops em série dentro de um lado — v4.47.0
-- Correção pedida em 30/11: a regra da v4.45 (mesma Referência = em série) juntava operações que eram paralelas.
-- Agora a etapa é "4" (em paralelo com as outras 4) ou "4a"/"4b": as de mesma letra seguem em série naquele lado.
alter table private.roteiro_etapas add column if not exists ramo text not null default '' check (ramo ~ '^[a-z]?$');

create or replace function public.web_roteiro_etapas_ler(p_slug text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_emp uuid;
begin
  v_emp := private.web_empresa(p_slug);
  return coalesce((select jsonb_object_agg(e.id_roteiro, e.etapa::text || e.ramo) from private.roteiro_etapas e where e.empresa_id = v_emp), '{}'::jsonb);
end $$;

-- p_itens: JSON [{"id_roteiro": "...", "etapa": "4" | "4a"}, …]
create or replace function public.web_roteiro_etapas_salvar(p_slug text, p_id_produto text, p_itens text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_emp uuid; arr jsonb; it jsonb; n int := 0; m text[];
begin
  v_emp := private.web_empresa(p_slug);
  perform private.servidor_exige(v_emp, 'salvarFichaProduto', true);
  begin arr := coalesce(nullif(p_itens, ''), '[]')::jsonb; exception when others then raise exception 'Etapas inválidas.'; end;
  if jsonb_typeof(arr) <> 'array' then raise exception 'Etapas inválidas.'; end if;
  delete from private.roteiro_etapas e where e.empresa_id = v_emp
    and e.id_roteiro in (select r.id_roteiro from public.roteiro_produto r where r.empresa_id = v_emp and r.id_produto = p_id_produto);
  for it in select * from jsonb_array_elements(arr) loop
    m := regexp_match(lower(btrim(coalesce(it->>'etapa', ''))), '^(\d{1,3})([a-z]?)$');
    if m is null or m[1]::int < 1 then raise exception 'Etapa inválida: use um número (4) ou número com letra (4a, 4b).'; end if;
    if not exists (select 1 from public.roteiro_produto r where r.empresa_id = v_emp and r.id_roteiro = it->>'id_roteiro' and r.id_produto = p_id_produto) then
      raise exception 'Operação do roteiro não encontrada neste produto.';
    end if;
    insert into private.roteiro_etapas (empresa_id, id_roteiro, etapa, ramo) values (v_emp, it->>'id_roteiro', m[1]::int, coalesce(m[2], ''))
      on conflict (empresa_id, id_roteiro) do update set etapa = excluded.etapa, ramo = excluded.ramo, atualizado_em = now();
    n := n + 1;
  end loop;
  return jsonb_build_object('ok', true, 'gravadas', n, 'etapas', public.web_roteiro_etapas_ler(p_slug));
end $$;

revoke all on function public.web_roteiro_etapas_ler(text) from public, anon;
revoke all on function public.web_roteiro_etapas_salvar(text, text, text) from public, anon;
grant execute on function public.web_roteiro_etapas_ler(text) to authenticated;
grant execute on function public.web_roteiro_etapas_salvar(text, text, text) to authenticated;
