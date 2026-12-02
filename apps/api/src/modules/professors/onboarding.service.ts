import type { Request } from 'express';
import type { z } from 'zod';

import { getAdminClient } from '../../config/supabase.js';
import { AppError } from '../../utils/app-error.js';
import { mapRpcError } from '../../utils/map-rpc-error.js';
import { getProfessorOnboarding } from '../auth/auth.service.js';
import * as chatbotService from '../chatbot/chatbot.service.js';
import type { answerSchema } from '../chatbot/chatbot.schemas.js';

type AnswerInput = z.infer<typeof answerSchema>;

function requireProfessor(req: Request) {
  if (!req.user) throw AppError.unauthorized();
  if (req.user.role !== 'professor') throw AppError.forbidden('Apenas professores fazem este questionário.');
  return req.user;
}

/** Cria ou retoma a sessão de perfil do professor logado. */
export async function startSession(req: Request) {
  const user = requireProfessor(req);
  const admin = getAdminClient();

  const { data: existing } = await admin
    .from('chatbot_sessions')
    .select('id, status, started_at')
    .eq('profile_id', user.id)
    .eq('audience', 'professor')
    .eq('status', 'in_progress')
    .order('started_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (existing) {
    const next = await chatbotService.getNextQuestion(existing.id, { audience: 'professor', ownerProfileId: user.id });
    return { sessionId: existing.id, resumed: true, ...next };
  }

  const { data, error } = await admin
    .from('chatbot_sessions')
    .insert({ tenant_id: user.tenantId, profile_id: user.id, audience: 'professor', channel: 'web' })
    .select('id')
    .single();
  if (error) mapRpcError(error);
  if (!data) throw AppError.badRequest('Não foi possível iniciar o questionário.');

  const next = await chatbotService.getNextQuestion(data.id, { audience: 'professor', ownerProfileId: user.id });
  return { sessionId: data.id, resumed: false, ...next };
}

export async function nextQuestion(req: Request, sessionId: string) {
  const user = requireProfessor(req);
  return chatbotService.getNextQuestion(sessionId, { audience: 'professor', ownerProfileId: user.id });
}

export async function answer(req: Request, sessionId: string, input: AnswerInput) {
  const user = requireProfessor(req);
  return chatbotService.saveAnswer(sessionId, input, { audience: 'professor', ownerProfileId: user.id });
}

export async function review(req: Request, sessionId: string) {
  const user = requireProfessor(req);
  const { session, answers } = await chatbotService.reviewSession(sessionId, { audience: 'professor', ownerProfileId: user.id });
  return { session, answers };
}

/** Conclui: build_professor_profile grava traits, interesses, foco e a data de onboarding. */
export async function complete(req: Request, sessionId: string) {
  const user = requireProfessor(req);
  await chatbotService.getSession(sessionId, { audience: 'professor', ownerProfileId: user.id });

  const admin = getAdminClient();
  const { data, error } = await admin.rpc('build_professor_profile', { p_session_id: sessionId });
  if (error) mapRpcError(error);

  const onboarding = await getProfessorOnboarding(user.id);
  return { profile: data, onboarding };
}

export async function status(req: Request) {
  const user = requireProfessor(req);
  return getProfessorOnboarding(user.id);
}
