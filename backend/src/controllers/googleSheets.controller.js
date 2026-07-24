// Shim: forwards to the new sheet webhook controller so legacy imports keep working.
const { triggerWebhookBackup } = require('./webhook.controller');

module.exports = {
  triggerCalendarBackup: triggerWebhookBackup,
};
