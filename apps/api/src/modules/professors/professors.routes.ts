import { Router } from 'express';

import { requireRole } from '../../middlewares/role.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { answerSchema, sessionIdParamsSchema } from '../chatbot/chatbot.schemas.js';
import * as professorsController from './professors.controller.js';
import {
  professorRequirementRuleSchema,
  requirementRuleIdParamsSchema,
  updateProfessorProfileSchema,
} from './professors.schemas.js';

export const professorsRouter = Router();
const professorOnly = requireRole('professor');

professorsRouter.get('/me/onboarding', professorOnly, professorsController.onboardingStatus);
professorsRouter.post('/me/onboarding/session', professorOnly, professorsController.onboardingStart);
professorsRouter.get(
  '/me/onboarding/session/:id/next',
  professorOnly,
  validate({ params: sessionIdParamsSchema }),
  professorsController.onboardingNext,
);
professorsRouter.post(
  '/me/onboarding/session/:id/answers',
  professorOnly,
  validate({ params: sessionIdParamsSchema, body: answerSchema }),
  professorsController.onboardingAnswer,
);
professorsRouter.get(
  '/me/onboarding/session/:id/review',
  professorOnly,
  validate({ params: sessionIdParamsSchema }),
  professorsController.onboardingReview,
);
professorsRouter.post(
  '/me/onboarding/session/:id/complete',
  professorOnly,
  validate({ params: sessionIdParamsSchema }),
  professorsController.onboardingComplete,
);

professorsRouter.put(
  '/me/profile',
  requireRole('professor'),
  validate({ body: updateProfessorProfileSchema }),
  professorsController.updateMe,
);
professorsRouter.get('/me/requests', requireRole('professor'), professorsController.myRequests);
professorsRouter.get('/me/visits', requireRole('professor'), professorsController.myVisits);

professorsRouter.get('/requirement-rules', requireRole('admin'), professorsController.listRules);
professorsRouter.post(
  '/requirement-rules',
  requireRole('admin'),
  validate({ body: professorRequirementRuleSchema }),
  professorsController.createRule,
);
professorsRouter.patch(
  '/requirement-rules/:id',
  requireRole('admin'),
  validate({ params: requirementRuleIdParamsSchema, body: professorRequirementRuleSchema.partial() }),
  professorsController.updateRule,
);
professorsRouter.delete(
  '/requirement-rules/:id',
  requireRole('admin'),
  validate({ params: requirementRuleIdParamsSchema }),
  professorsController.deleteRule,
);
