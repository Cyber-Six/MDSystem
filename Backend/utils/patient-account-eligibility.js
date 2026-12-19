// Initial onboarding requires a full record and approved personal information.
module.exports = `
  EXISTS (
    SELECT 1 FROM "patientUpdateLog" pul
    JOIN "MedicalHistory" mh ON mh.id = pul.id
    WHERE pul."patientId" = uc.id AND pul.scope = 'Both' AND pul.status = 'Approved'
  )
  AND EXISTS (
    SELECT 1 FROM "UsersPersonalLog" upl WHERE upl.user_id = uc.id AND upl.status = 'Approved'
  )
`;
