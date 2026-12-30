/**
 * Which Ready-made setup is picked. It is held here, outside React and the Developer
 * panel, so that a pick outlasts the panel and may come before the drive has loaded.
 */
import {
  readyMadeSetups,
  type DriveSession,
  type ReadyMadeSetup,
} from '../simulation/driveSession'

export function createSetupPicker() {
  let picked = readyMadeSetups[0]!
  let drive: DriveSession | undefined

  return {
    picked: () => picked,
    pick(choice: ReadyMadeSetup) {
      picked = choice
      drive?.changeSetup(choice.setup)
    },
    /** Once the drive has loaded. */
    connect(session: DriveSession) {
      drive = session
      session.changeSetup(picked.setup)
    },
  }
}

export type SetupPicker = ReturnType<typeof createSetupPicker>
