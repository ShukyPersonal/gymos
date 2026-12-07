const { evaluateDoctorOutput, DIRECTORY_CHECK, NOTIFEE } = require('../expo-doctor-ci');

const notifeeOnly = `
Running 18 checks on your project...
17/18 checks passed. 1 checks failed. Possible issues detected:

✖ ${DIRECTORY_CHECK}
The following issues were found when validating your dependencies against React Native Directory:
  Unmaintained: ${NOTIFEE}
Advice:
Use libraries that are actively maintained.

1 check failed, indicating possible issues with the project.
`;

describe('evaluateDoctorOutput', () => {
  test('a clean run passes', () => {
    expect(evaluateDoctorOutput('18/18 checks passed.', 0)).toEqual({ ok: true, reason: 'passed' });
  });

  test('the Notifee unmaintained warning is the one allowed failure', () => {
    expect(evaluateDoctorOutput(notifeeOnly, 1).ok).toBe(true);
  });

  test('another unmaintained package still fails', () => {
    const text = notifeeOnly.replace(NOTIFEE, '@notifee/react-native\n  Unmaintained: some-other-lib');
    expect(evaluateDoctorOutput(text, 1).ok).toBe(false);
  });

  test('a version mismatch still fails', () => {
    const text = `${notifeeOnly}\n✖ Check that packages match versions required by installed Expo SDK\n3 packages out of date.\n`;
    const verdict = evaluateDoctorOutput(text, 1);
    expect(verdict.ok).toBe(false);
    expect(verdict.reason).toMatch(/versions required/);
  });

  test('unknown local modules are not ignored unless doctor itself was configured to skip them', () => {
    const text = notifeeOnly.replace(
      `Unmaintained: ${NOTIFEE}`,
      `Unmaintained: ${NOTIFEE}\n  No metadata available: exit-info, gymos-widget`,
    );
    expect(evaluateDoctorOutput(text, 1).ok).toBe(false);
  });
});
