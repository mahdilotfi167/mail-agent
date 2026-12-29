// Adapt only the two mock strings used in the recording. The normal app,
// its mock responses, the DOM and the approval workflow are untouched.
export const demoCopy = {
  name: 'readme-budget-fixture',
  enforce: 'pre',
  transform(code, id) {
    if (!id.replaceAll('\\', '/').endsWith('/src/api/mock.ts')) return;
    const response = /Here is what I found\. The budget thread[^'\n]+items that need action\./;
    if (!response.test(code) || !code.includes('Confirm the headcount line.')) {
      throw new Error('Review the mock budget scenario before recording again.');
    }
    return code.replace('Confirm the headcount line.', 'Check travel and contractor costs.')
      .replace(response, 'Sara [[m1]] needs two answers before Thursday. Does travel cover the Tehran offsite? Can contractor costs move to Q1 without changing the total?');
  },
};
