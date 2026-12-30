# The garage is a panel beside the running drive

The garage opens as a panel while the Sedan keeps driving, and moving a control changes the car where it is, even at speed. A separate full-screen garage that pauses the drive would be simpler, because every change could then start a new drive. We chose the panel because the player feels each change at once and there is only one place to tune.

## Consequences

The simulation must take new values during a drive and keep its motion: position, speed, engine speed, gear and boost. Loading a whole setup still Resets, so that drives with two setups start the same way.
