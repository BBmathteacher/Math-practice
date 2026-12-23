// Which stored IDs and unit names belong together after a revision or replacement of materials. Stored figures are never
// rewritten; this list is applied when they are read (class-months.js, 学習カルテ). Add a line with every release that
// replaces materials or renames a unit. IDs and unit names only.
(function (root) {
  const unit = (...names) => JSON.stringify(names);
  const links = {
    // [subject, chapter, section, subunit] before → after
    units: {},
    // "material ID|original question ID" before → after
    originals: {},
    // question ID → "material ID|original question ID", for questions counted without their original question
    questions: {}
  };
  root.MathPracticeLearningLinks = links;
  if (typeof module !== "undefined") module.exports = {...links, unit};
})(typeof window !== "undefined" ? window : globalThis);
