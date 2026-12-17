import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import * as controller from '../controllers/newsletter-controller';
import { clientIpKey } from '../middleware/rate-limit-middleware';
import { t } from '../i18n';

const router = Router();

const publicRateLimit = rateLimit({
  keyGenerator: req => clientIpKey(req),
  windowMs: 60 * 1000,
  max: 10,
  // Texte traduit à chaque refus (la langue vient de la requête), pas figé au chargement du module.
  handler: (_req, res) => {
    res.status(429).json({ success: false, message: t('Trop de requêtes. Veuillez réessayer dans une minute.') });
  }
});

const trackRateLimit = rateLimit({
  keyGenerator: req => clientIpKey(req),
  windowMs: 60 * 1000,
  max: 120,
  message: { success: false, message: 'Trop de requêtes.' }
});

router.get('/track/open', trackRateLimit, controller.trackOpenHandler);

router.use(publicRateLimit);
router.post('/subscribe', controller.subscribeHandler);
router.get('/confirm', controller.confirmHandler);
router.post('/confirm', controller.confirmHandler);
router.get('/unsubscribe', controller.unsubscribeHandler);
router.post('/unsubscribe', controller.unsubscribeHandler);

export default router;
