-- gut_036 — Etapas paralelas na sequência operacional (roteiro do produto) — v4.45.0
-- Cada operação do roteiro pode ter um número de ETAPA. Operações com a mesma etapa acontecem em paralelo
-- (ex.: bolso traseiro e bolso dianteiro, ambas na etapa 4) e se juntam na etapa seguinte.
-- Dentro de uma etapa, operações com a mesma "Referência" (componente: frente, costas…) seguem em série.
-- Sem etapa gravada, vale a ordem (1, 2, 3…), como antes. Fica numa tabela à parte, pelo ID_ROTEIRO, para
-- não mexer no motor: a ficha grava o roteiro como sempre e, em seguida, as etapas.

create table if not exists private.roteiro_etapas (
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  id_roteiro text not null,
  etapa int not null check (etapa between 1 and 999),
  atualizado_em timestamptz not null default now(),
  primary key (empresa_id, id_roteiro)
);
alter table private.roteiro_etapas enable row level security;

-- {id_roteiro: etapa} das operações do roteiro da empresa
create or replace function public.web_roteiro_etapas_ler(p_slug text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_emp uuid;
begin
  v_emp := private.web_empresa(p_slug);
  return coalesce((select jsonb_object_agg(e.id_roteiro, e.etapa) from private.roteiro_etapas e where e.empresa_id = v_emp), '{}'::jsonb);
end $$;

-- p_itens: JSON [{"id_roteiro": "...", "etapa": 4}, …] com as operações do produto. Substitui as etapas do produto.
create or replace function public.web_roteiro_etapas_salvar(p_slug text, p_id_produto text, p_itens text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_emp uuid; arr jsonb; it jsonb; n int := 0;
begin
  v_emp := private.web_empresa(p_slug);
  perform private.servidor_exige(v_emp, 'salvarFichaProduto', true);
  begin arr := coalesce(nullif(p_itens, ''), '[]')::jsonb; exception when others then raise exception 'Etapas inválidas.'; end;
  if jsonb_typeof(arr) <> 'array' then raise exception 'Etapas inválidas.'; end if;
  delete from private.roteiro_etapas e where e.empresa_id = v_emp
    and e.id_roteiro in (select r.id_roteiro from public.roteiro_produto r where r.empresa_id = v_emp and r.id_produto = p_id_produto);
  for it in select * from jsonb_array_elements(arr) loop
    if (it->>'etapa') !~ '^\d{1,3}$' or (it->>'etapa')::int < 1 then raise exception 'Etapa inválida: use números a partir de 1.'; end if;
    if not exists (select 1 from public.roteiro_produto r where r.empresa_id = v_emp and r.id_roteiro = it->>'id_roteiro' and r.id_produto = p_id_produto) then
      raise exception 'Operação do roteiro não encontrada neste produto.';
    end if;
    insert into private.roteiro_etapas (empresa_id, id_roteiro, etapa) values (v_emp, it->>'id_roteiro', (it->>'etapa')::int)
      on conflict (empresa_id, id_roteiro) do update set etapa = excluded.etapa, atualizado_em = now();
    n := n + 1;
  end loop;
  return jsonb_build_object('ok', true, 'gravadas', n, 'etapas', public.web_roteiro_etapas_ler(p_slug));
end $$;

revoke all on function public.web_roteiro_etapas_ler(text) from public, anon;
revoke all on function public.web_roteiro_etapas_salvar(text, text, text) from public, anon;
grant execute on function public.web_roteiro_etapas_ler(text) to authenticated;
grant execute on function public.web_roteiro_etapas_salvar(text, text, text) to authenticated;
