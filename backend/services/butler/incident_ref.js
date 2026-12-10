const { createHash } = require('crypto');

function incidentRef(workspace, alertId) {
  return 'R' + createHash('sha256').update(JSON.stringify([workspace, alertId])).digest('hex').slice(0, 10).toUpperCase();
}

function alertPath(id, ws) {
  return (id.startsWith('Orders|') ? '/analytics?tab=orders&alert=' : '/risk?alert=') + encodeURIComponent(id) + '&workspace=' + (ws === 'demo' ? 'demo' : 'real');
}

module.exports = { incidentRef, alertPath };
