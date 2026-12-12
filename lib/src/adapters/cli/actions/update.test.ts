import path from 'node:path';

import { actionUpdate } from '../../../app/package/action-update';
import { FiledistConfig } from '../../../shared/types';

import { runUpdate } from './update';

jest.mock('../../../app/package/action-update', () => ({
  actionUpdate: jest.fn(),
}));
const mockActionUpdate = actionUpdate as jest.MockedFunction<typeof actionUpdate>;

const CONFIG: FiledistConfig = {
  sets: [{ package: 'config-pkg@1.0.0', output: { path: './out' }, selector: {} }],
};

describe('runUpdate — summary output', () => {
  it('prints the summary line with the total time (acceptance)', async () => {
    mockActionUpdate.mockResolvedValue({ added: 2, modified: 1, deleted: 0, skipped: 5 });
    const spy = jest.spyOn(console, 'log').mockImplementation(() => void 0);
    try {
      await runUpdate(CONFIG, [], '/cwd', path.join('/cwd', '.filedist.lock'));
      expect(spy).toHaveBeenCalledWith(
        expect.stringMatching(
          /^Update complete: 2 added, 1 modified, 0 deleted, 5 skipped \(took \d+\.\ds\)\.$/,
        ),
      );
    } finally {
      spy.mockRestore();
    }
  });
});
