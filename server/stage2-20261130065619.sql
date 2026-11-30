-- Prevent legacy access forms from overriding the approved permanent-free / paid-series rules.
-- These guards are inactive until the stage-two activation checks have passed.
create function public.zb_access_fixed_rules() returns trigger
language plpgsql security invoker set search_path='' as $$
declare kind text;
begin
 if not public.zb_access_enforced() then return new;end if;
 kind:=public.zb_access_class(new.course_id);
 if kind in ('free','preview') then new.mode:='public_free';new.preview_sections:='{}';
 elsif kind='paid' then new.mode:='paid';new.preview_sections:='{}';end if;
 return new;
end $$;
create trigger zb_access_fixed_rules before insert or update on public.zb_course_access for each row execute function public.zb_access_fixed_rules();
create function public.zb_access_course_policy_sync() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 if public.zb_access_enforced() and public.zb_access_class(new.id) in ('free','preview','paid') then
  insert into public.zb_course_access(course_id,mode) values(new.id,case when public.zb_access_class(new.id) in ('free','preview') then 'public_free' else 'paid' end)
  on conflict(course_id) do update set mode=excluded.mode,preview_sections='{}',updated_at=now();
 end if;
 return new;
end $$;
create trigger zb_access_course_policy_sync after insert or update of payload,published on public.zb_courses for each row execute function public.zb_access_course_policy_sync();
revoke all on function public.zb_access_fixed_rules(),public.zb_access_course_policy_sync() from public,anon,authenticated;
grant execute on function public.zb_access_fixed_rules(),public.zb_access_course_policy_sync() to service_role;

