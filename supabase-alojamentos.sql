-- Execute no SQL Editor do projeto Supabase antes de usar a aba Alojamentos.
create or replace function public.alojamento_galpoes_validos(p_galpoes jsonb, p_total integer)
returns boolean
language plpgsql
immutable
set search_path = public
as $$
declare
  item jsonb;
  nomes text[] := array[]::text[];
  nome text;
  quantidade numeric;
  soma numeric := 0;
begin
  if jsonb_typeof(p_galpoes) is distinct from 'array' or p_total is null or p_total <= 0 then
    return false;
  end if;
  for item in select value from jsonb_array_elements(p_galpoes) loop
    if jsonb_typeof(item) is distinct from 'object'
       or jsonb_typeof(item->'nome') is distinct from 'string'
       or jsonb_typeof(item->'animais') is distinct from 'number'
       or (item->>'animais') !~ '^[0-9]+$' then
      return false;
    end if;
    nome := lower(btrim(item->>'nome'));
    quantidade := (item->>'animais')::numeric;
    if nome = '' or nome = any(nomes) or quantidade <= 0 then
      return false;
    end if;
    nomes := array_append(nomes, nome);
    soma := soma + quantidade;
    if soma > p_total then
      return false;
    end if;
  end loop;
  return true;
end;
$$;

create table if not exists public.alojamentos_previsao (
  id bigint generated always as identity primary key,
  integrado_nome text not null check (length(btrim(integrado_nome)) > 0),
  data_alojamento date not null,
  animais_alojados integer not null check (animais_alojados > 0),
  galpoes jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  constraint alojamentos_previsao_galpoes_validos
    check (public.alojamento_galpoes_validos(galpoes, animais_alojados)),
  constraint alojamentos_previsao_integrado_data_unique unique (integrado_nome, data_alojamento)
);

alter table public.alojamentos_previsao enable row level security;
drop policy if exists "Usuarios autenticados acessam alojamentos" on public.alojamentos_previsao;
create policy "Usuarios autenticados acessam alojamentos"
  on public.alojamentos_previsao for all to authenticated
  using (true) with check (true);

grant select, insert, update on public.alojamentos_previsao to authenticated;
grant usage, select on sequence public.alojamentos_previsao_id_seq to authenticated;
