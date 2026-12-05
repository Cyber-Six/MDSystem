import React from 'react';
import SectionWrapper, { formatReviewDate, ReviewChip, ReviewGroup } from './SectionWrapper';

export default function MedicalHistorySection({ medicalHistory, catalogs = {}, isLocked = false }) {
  const conditions = medicalHistory?.conditions ?? [];
  if (!conditions.length && !medicalHistory?.noSelfConditions && !medicalHistory?.noFamilyConditions) return null;

  const groups = [
    { title: 'Yourself', noConditions: medicalHistory?.noSelfConditions, entries: conditions.filter((condition) => !condition.relationship) },
    { title: 'Family', noConditions: medicalHistory?.noFamilyConditions, entries: conditions.filter((condition) => condition.relationship) },
  ];

  return (
    <SectionWrapper title="Medical History" isLocked={isLocked}>
      {groups.filter(({ entries, noConditions }) => entries.length > 0 || noConditions).map(({ title, entries, noConditions }) => (
        <ReviewGroup key={title} title={title}>
          <div className="flex flex-wrap gap-2">
            {noConditions && <ReviewChip tone="condition">N/A — no applicable conditions</ReviewChip>}
            {entries.map((condition) => {
              const index = conditions.indexOf(condition);
              const name = catalogs.medicalConditionCatalog?.find((item) => String(item.id) === String(condition.conditionId))?.name;
              const detail = [condition.relationship, formatReviewDate(condition.diagnosedDate), name && condition.description]
                .filter(Boolean).join(' · ');
              return (
                <ReviewChip key={condition.id ?? index} tone="condition" detail={detail} data-review-entry={`medicalHistory:${index}`}>
                  {name || condition.description || 'Unresolved choice'}
                </ReviewChip>
              );
            })}
          </div>
        </ReviewGroup>
      ))}
    </SectionWrapper>
  );
}
