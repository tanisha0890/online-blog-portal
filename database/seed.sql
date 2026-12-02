-- Optional content seed. Add accounts through the registration page, then replace author UUID below.
insert into public.categories(name,slug,description) values ('Ideas','ideas','Essays and ideas'),('Guides','guides','Practical guides'),('Culture','culture','Culture and creativity') on conflict(slug) do nothing;
insert into public.tags(name,slug) values ('Writing','writing'),('Design','design'),('Technology','technology') on conflict(slug) do nothing;
