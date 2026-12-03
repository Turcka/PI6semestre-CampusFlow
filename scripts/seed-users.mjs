#!/usr/bin/env node
/**
 * Cria usuários de desenvolvimento (admin, promotor, professor) com senha conhecida,
 * vincula cursos ao promotor, cria disponibilidade e gera slots.
 *
 * Uso (na raiz):
 *   npm run seed:users
 *
 * Credenciais padrão (senha CampusFlow123!):
 *   admin@campusflow.local
 *   promotor@campusflow.local          perfil equilibrado
 *   professor@campusflow.local         perfil equilibrado (substituto)
 *   promotor.pratica@campusflow.local  prática, laboratórios, Engenharia de Computação
 *   prof.pratica@campusflow.local
 *   promotor.academico@campusflow.local teoria, pesquisa, foco acadêmico
 *   prof.teoria@campusflow.local
 *   promotor.carreira@campusflow.local  mercado e empregabilidade
 *   prof.carreira@campusflow.local
 */
import { createClient } from '@supabase/supabase-js';
import { config } from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

config({ path: path.join(ROOT, 'apps', 'api', '.env') });
config({ path: path.join(ROOT, '.env') });

const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const TENANT_ID = '11111111-1111-1111-1111-111111111111';
const CAMPUS_ID = '22222222-2222-2222-2222-222222222222';
const COURSE_EC = '33333333-3333-3333-3333-333333333302';
const COURSE_EQ = '33333333-3333-3333-3333-333333333301';
const PASSWORD = 'CampusFlow123!';
const COURSE_ADM = '33333333-3333-3333-3333-333333333304';

function avatarFor(name) {
  return `https://api.dicebear.com/9.x/initials/png?seed=${encodeURIComponent(name)}&size=256`;
}

/** Foto placeholder determinística (sem upload) para o promotor demo ficar "apto". */
const PLACEHOLDER_AVATAR = avatarFor('Promotor Demo');

const USERS = [
  { email: 'admin@campusflow.local', fullName: 'Admin CampusFlow', role: 'admin', birthDate: '1990-01-15' },
  {
    email: 'promotor@campusflow.local',
    fullName: 'Promotor Demo',
    role: 'promotor',
    birthDate: '1998-05-10',
    avatarUrl: PLACEHOLDER_AVATAR,
    traits: { perfil_tecnico: 0.55, comunicacao: 0.6, aprendizagem_pratica: 0.5, aprendizagem_teorica: 0.5 },
    preferredFocus: ['tecnico', 'academico', 'profissional', 'institucional'],
    interests: [
      { slug: 'tecnologia', level: 3 },
      { slug: 'pesquisa', level: 3 },
      { slug: 'empreendedorismo', level: 3 },
    ],
    maxVisitsPerDay: 1,
    familiarity: 4,
  },
  {
    email: 'professor@campusflow.local',
    fullName: 'Professor Demo',
    role: 'professor',
    birthDate: '1980-03-22',
    area: 'Engenharia de Computação',
    topics: ['algoritmos', 'sistemas', 'laboratórios'],
    isSubstitute: true,
    traits: { perfil_tecnico: 0.55, comunicacao: 0.5, aprendizagem_pratica: 0.5, aprendizagem_teorica: 0.5 },
    preferredFocus: ['tecnico', 'academico', 'profissional', 'institucional'],
    interests: [
      { slug: 'tecnologia', level: 3 },
      { slug: 'pesquisa', level: 3 },
      { slug: 'laboratorios', level: 3 },
    ],
  },
  {
    email: 'promotor.pratica@campusflow.local',
    fullName: 'Marina Prática',
    role: 'promotor',
    birthDate: '1999-02-14',
    avatarUrl: avatarFor('Marina Prática'),
    courseIds: [COURSE_EC],
    familiarity: 5,
    traits: { aprendizagem_pratica: 0.92, aprendizagem_teorica: 0.12, perfil_tecnico: 0.8, comunicacao: 0.45 },
    preferredFocus: ['tecnico'],
    interests: [
      { slug: 'laboratorios', level: 5 },
      { slug: 'tecnologia', level: 5 },
    ],
    maxVisitsPerDay: 4,
    experienceLevel: 4,
  },
  {
    email: 'prof.pratica@campusflow.local',
    fullName: 'Helena Prática',
    role: 'professor',
    birthDate: '1982-04-12',
    courseIds: [COURSE_EC],
    primaryCourseId: COURSE_EC,
    area: 'Laboratórios de computação',
    topics: ['robótica', 'laboratórios', 'projetos'],
    isSubstitute: false,
    traits: { aprendizagem_pratica: 0.95, aprendizagem_teorica: 0.1, perfil_tecnico: 0.85 },
    preferredFocus: ['tecnico'],
    interests: [
      { slug: 'laboratorios', level: 5 },
      { slug: 'tecnologia', level: 5 },
    ],
  },
  {
    email: 'promotor.academico@campusflow.local',
    fullName: 'Caio Acadêmico',
    role: 'promotor',
    birthDate: '1996-11-03',
    avatarUrl: avatarFor('Caio Acadêmico'),
    courseIds: [COURSE_EC, COURSE_EQ],
    familiarity: 4,
    traits: { aprendizagem_pratica: 0.12, aprendizagem_teorica: 0.9, perfil_tecnico: 0.4, comunicacao: 0.55 },
    preferredFocus: ['academico'],
    interests: [
      { slug: 'pesquisa', level: 5 },
      { slug: 'tecnologia', level: 3 },
    ],
    maxVisitsPerDay: 4,
    experienceLevel: 5,
  },
  {
    email: 'prof.teoria@campusflow.local',
    fullName: 'Lívia Teoria',
    role: 'professor',
    birthDate: '1978-09-30',
    courseIds: [COURSE_EC, COURSE_EQ],
    primaryCourseId: COURSE_EQ,
    area: 'Pesquisa e fundamentos',
    topics: ['pesquisa', 'fundamentos', 'metodologia'],
    isSubstitute: false,
    traits: { aprendizagem_pratica: 0.1, aprendizagem_teorica: 0.92, perfil_tecnico: 0.45 },
    preferredFocus: ['academico'],
    interests: [
      { slug: 'pesquisa', level: 5 },
      { slug: 'tecnologia', level: 2 },
    ],
  },
  {
    email: 'promotor.carreira@campusflow.local',
    fullName: 'Bruno Carreira',
    role: 'promotor',
    birthDate: '1994-07-21',
    avatarUrl: avatarFor('Bruno Carreira'),
    courseIds: [COURSE_EC, COURSE_ADM],
    familiarity: 4,
    traits: { aprendizagem_pratica: 0.35, aprendizagem_teorica: 0.35, comunicacao: 0.85 },
    preferredFocus: ['profissional'],
    interests: [{ slug: 'empreendedorismo', level: 5 }],
    maxVisitsPerDay: 4,
    experienceLevel: 4,
  },
  {
    email: 'prof.carreira@campusflow.local',
    fullName: 'Renata Carreira',
    role: 'professor',
    birthDate: '1985-01-08',
    courseIds: [COURSE_EC, COURSE_ADM],
    primaryCourseId: COURSE_EC,
    area: 'Carreira e mercado',
    topics: ['estágio', 'empregabilidade', 'mercado'],
    isSubstitute: false,
    traits: { aprendizagem_pratica: 0.4, aprendizagem_teorica: 0.35, comunicacao: 0.8 },
    preferredFocus: ['profissional'],
    interests: [{ slug: 'empreendedorismo', level: 5 }],
  },
];

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error('SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY são obrigatórios (apps/api/.env).');
  process.exit(1);
}

const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function findUserByEmail(email) {
  const { data, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (error) throw error;
  return (data.users ?? []).find((u) => u.email?.toLowerCase() === email.toLowerCase()) ?? null;
}

async function ensureUser(spec) {
  let user = await findUserByEmail(spec.email);
  if (!user) {
    const { data, error } = await admin.auth.admin.createUser({
      email: spec.email,
      password: PASSWORD,
      email_confirm: true,
      user_metadata: {
        tenant_id: TENANT_ID,
        role: spec.role,
        full_name: spec.fullName,
        birth_date: spec.birthDate ?? null,
      },
    });
    if (error) throw error;
    user = data.user;
    console.log(`+ criado ${spec.role}: ${spec.email}`);
  } else {
    await admin.auth.admin.updateUserById(user.id, {
      password: PASSWORD,
      email_confirm: true,
      ban_duration: 'none',
      user_metadata: {
        tenant_id: TENANT_ID,
        role: spec.role,
        full_name: spec.fullName,
        birth_date: spec.birthDate ?? null,
      },
    });
    console.log(`~ atualizado ${spec.role}: ${spec.email}`);
  }

  // Garante profile (trigger pode ter criado; upsert cobre falhas)
  const { error: profileError } = await admin.from('profiles').upsert({
    id: user.id,
    tenant_id: TENANT_ID,
    full_name: spec.fullName,
    email: spec.email,
    role: spec.role,
    birth_date: spec.birthDate ?? null,
    avatar_url: spec.avatarUrl ?? null,
    is_active: true,
    is_banned: false,
    banned_at: null,
    banned_by: null,
    ban_reason: null,
  });
  if (profileError) throw profileError;

  if (spec.role === 'promotor') {
    // Onboarding já concluído e teste comportamental válido por 6 meses (Sprint 1 / E5)
    const now = new Date();
    const testExpires = new Date(now);
    testExpires.setMonth(testExpires.getMonth() + 6);

    await admin.from('promoter_profiles').upsert({
      profile_id: user.id,
      bio: spec.bio ?? 'Promotor de demonstração.',
      preferred_focus: spec.preferredFocus ?? ['tecnico', 'academico', 'profissional', 'institucional'],
      traits: spec.traits ?? { perfil_tecnico: 0.7, comunicacao: 0.6 },
      experience_level: spec.experienceLevel ?? 4,
      max_visits_per_day: spec.maxVisitsPerDay ?? 1,
      accepts_auto_match: true,
      onboarding_completed_at: now.toISOString(),
      behavioral_test_completed_at: now.toISOString(),
      behavioral_test_expires_at: testExpires.toISOString(),
    });

    let courseIds = spec.courseIds;
    if (!courseIds?.length) {
      const { data: courses, error: coursesError } = await admin.from('courses').select('id').eq('tenant_id', TENANT_ID);
      if (coursesError) throw coursesError;
      courseIds = (courses ?? []).map((course) => course.id);
    }

    await admin.from('promoter_courses').delete().eq('promoter_id', user.id);
    if (courseIds.length) {
      const { error: courseError } = await admin.from('promoter_courses').insert(
        courseIds.map((courseId) => ({
          promoter_id: user.id,
          course_id: courseId,
          familiarity: spec.familiarity ?? 5,
        })),
      );
      if (courseError) throw courseError;
    }

    const interestSpecs = spec.interests ?? [
      { slug: 'tecnologia', level: 5 },
      { slug: 'carros', level: 5 },
      { slug: 'laboratorios', level: 5 },
    ];
    const { data: categories } = await admin
      .from('interest_categories')
      .select('id, slug')
      .eq('tenant_id', TENANT_ID)
      .in('slug', interestSpecs.map((item) => item.slug));
    if (categories?.length) {
      const levelBySlug = new Map(interestSpecs.map((item) => [item.slug, item.level]));
      await admin.from('promoter_interests').delete().eq('promoter_id', user.id);
      await admin.from('promoter_interests').insert(
        categories.map((category) => ({
          promoter_id: user.id,
          category_id: category.id,
          level: levelBySlug.get(category.slug) ?? 3,
        })),
      );
    }

    // Disponibilidade: seg–sex 09:00–17:00
    await admin.from('availability_rules').delete().eq('owner_id', user.id).eq('campus_id', CAMPUS_ID);
    const rules = [1, 2, 3, 4, 5].map((weekday) => ({
      tenant_id: TENANT_ID,
      owner_id: user.id,
      campus_id: CAMPUS_ID,
      weekday,
      start_time: '09:00:00',
      end_time: '17:00:00',
      slot_duration_minutes: 60,
      capacity: 1,
      is_active: true,
    }));
    const { error: rulesError } = await admin.from('availability_rules').insert(rules);
    if (rulesError) throw rulesError;

    const from = new Date();
    const to = new Date();
    to.setDate(to.getDate() + 30);
    const { data: inserted, error: slotsError } = await admin.rpc('generate_visit_slots', {
      p_tenant_id: TENANT_ID,
      p_from: from.toISOString().slice(0, 10),
      p_to: to.toISOString().slice(0, 10),
      p_owner_id: user.id,
    });
    if (slotsError) {
      console.warn(`! generate_visit_slots: ${slotsError.message}`);
    } else {
      console.log(`  slots gerados: ${inserted ?? 0}`);
    }

    const { data: eligibility } = await admin
      .from('vw_promoter_eligibility')
      .select('eligible, missing')
      .eq('profile_id', user.id)
      .maybeSingle();
    if (eligibility) {
      console.log(`  apto para visitas: ${eligibility.eligible ? 'sim' : `não (${(eligibility.missing ?? []).join(', ')})`}`);
    }
  }

  if (spec.role === 'professor') {
    const { error } = await admin.from('professor_profiles').upsert({
      profile_id: user.id,
      area: spec.area ?? 'Engenharia de Computação',
      topics: spec.topics ?? ['algoritmos', 'sistemas', 'laboratórios'],
      accepts_visits: true,
      accepts_auto_match: true,
      is_substitute: spec.isSubstitute ?? false,
      traits: spec.traits ?? { aprendizagem_pratica: 0.5, aprendizagem_teorica: 0.5, perfil_tecnico: 0.5 },
      preferred_focus: spec.preferredFocus ?? ['tecnico', 'academico'],
      onboarding_completed_at: new Date().toISOString(),
    });
    if (error) throw error;

    let courseIds = spec.courseIds;
    if (!courseIds?.length) {
      const { data: courses, error: coursesError } = await admin.from('courses').select('id').eq('tenant_id', TENANT_ID);
      if (coursesError) throw coursesError;
      courseIds = (courses ?? []).map((course) => course.id);
    }
    await admin.from('professor_courses').delete().eq('professor_id', user.id);
    if (courseIds.length) {
      const { error: courseError } = await admin.from('professor_courses').insert(
        courseIds.map((courseId) => ({
          professor_id: user.id,
          course_id: courseId,
          is_primary: spec.primaryCourseId ? courseId === spec.primaryCourseId : true,
        })),
      );
      if (courseError) throw courseError;
    }

    const interestSpecs = spec.interests ?? [];
    if (interestSpecs.length) {
      const { data: categories } = await admin
        .from('interest_categories')
        .select('id, slug')
        .eq('tenant_id', TENANT_ID)
        .in('slug', interestSpecs.map((item) => item.slug));
      if (categories?.length) {
        const levelBySlug = new Map(interestSpecs.map((item) => [item.slug, item.level]));
        await admin.from('professor_interests').delete().eq('professor_id', user.id);
        const { error: interestError } = await admin.from('professor_interests').insert(
          categories.map((category) => ({
            professor_id: user.id,
            category_id: category.id,
            level: levelBySlug.get(category.slug) ?? 3,
          })),
        );
        if (interestError) throw interestError;
      }
    }

    await admin.from('availability_rules').delete().eq('owner_id', user.id).eq('campus_id', CAMPUS_ID);
    const rules = [1, 2, 3, 4, 5].map((weekday) => ({
      tenant_id: TENANT_ID,
      owner_id: user.id,
      campus_id: CAMPUS_ID,
      weekday,
      start_time: '10:00:00',
      end_time: '16:00:00',
      slot_duration_minutes: 60,
      capacity: 1,
      is_active: true,
    }));
    const { error: rulesError } = await admin.from('availability_rules').insert(rules);
    if (rulesError) throw rulesError;

    const from = new Date();
    const to = new Date();
    to.setDate(to.getDate() + 30);
    const { error: slotsError } = await admin.rpc('generate_visit_slots', {
      p_tenant_id: TENANT_ID,
      p_from: from.toISOString().slice(0, 10),
      p_to: to.toISOString().slice(0, 10),
      p_owner_id: user.id,
    });
    if (slotsError) console.warn(`! generate_visit_slots professor: ${slotsError.message}`);
    await admin.from('visit_slots').update({ owner_role: 'professor' }).eq('owner_id', user.id);
  }

  return user;
}

async function main() {
  console.log('Seed de usuários de desenvolvimento…');
  for (const spec of USERS) {
    await ensureUser(spec);
  }
  console.log('\nPronto. Faça login em http://localhost:5173/login com:');
  for (const u of USERS) {
    console.log(`  ${u.email}  /  ${PASSWORD}  (${u.role})`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
