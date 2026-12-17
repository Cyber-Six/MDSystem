import React from 'react';
import { createRoot } from 'react-dom/client';
import InitialRecordDetailModal from '../../../mds-staff/src/modules/pending-requests/components/initial-record-detail-modal.jsx';
import RecordReviewModal from '../../../mds-staff/src/modules/pending-requests/components/record-review-modal.jsx';
import { ActionContext } from '../../../mds-staff/src/context/action-gate.jsx';
const fixture = window.staffFixture;
const root = createRoot(document.getElementById('root'));
const can = (action, branch) => action === 'emr_allow_set_vital_sign' &&
  Boolean(fixture.vitalsPermission && [branch, 'Both'].includes(fixture.vitalsPermission));
let openCount = 0;
window.renderStaff = () => {
  const Component = fixture.view === 'detail' ? InitialRecordDetailModal : RecordReviewModal;
  root.render(
    <ActionContext.Provider value={can}>
      <Component key={`${fixture.ticket.id}:${fixture.ticket.status}:${openCount}`} ticket={fixture.ticket} staffRole="both"
        onClose={() => { window.closedReview = true; }}
        onAction={(_, status) => { fixture.ticket.status = status; window.actions.push(status); }} />
    </ActionContext.Provider>,
  );
};
window.reopenStaff = () => {
  openCount += 1;
  window.renderStaff();
};
window.actions = [];
window.renderStaff();
