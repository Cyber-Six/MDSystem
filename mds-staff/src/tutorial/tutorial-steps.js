// IDs represent controls or sections and stay stable across UI and copy edits.
export function tutorialStep(id, title, description) {
  return {
    'data-tutorial-step': id,
    'data-tutorial-title': title,
    'data-tutorial-description': description,
  };
}
