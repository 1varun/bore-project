/** Hydraulics utilities are compiled separately and scoped so they can't change the main dashboard's utility classes. */
/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/hydraulics/**/*.{js,jsx}'],
  important: '.hydraulics-root',
  corePlugins: { preflight: false },
};
