const PDFDocument = require('pdfkit');
const { renderAnalyticsReport } = require('./analytics-pdf-layout');

test('a long metric spans pages with one bookmark and all category labels', async () => {
  const doc = new PDFDocument({ size: 'letter', layout: 'landscape', margin: 0 });
  doc.resume();
  const labels = Array.from({ length: 70 }, (_, index) => 'Category-' + index);
  const pages = jest.spyOn(doc, 'addPage');
  const bookmarks = jest.spyOn(doc.outline, 'addItem');
  const text = jest.spyOn(doc, 'text');
  try {
    await renderAnalyticsReport(doc, {
      report: { generatedAt: '2026-12-01T00:00:00Z' },
      sections: [{ title: 'Visits', labels, values: labels.map(() => 1), total: labels.length }],
    });
    expect(pages).toHaveBeenCalled();
    expect(bookmarks).toHaveBeenCalledTimes(1);
    expect(bookmarks).toHaveBeenCalledWith('Visits');
    expect(text.mock.calls.map(([value]) => value).filter(value => /^Category-/.test(value))).toEqual(labels);
  } finally {
    doc.end();
  }
});
