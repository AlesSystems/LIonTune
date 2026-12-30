# Saved setups hold only the values the player can tune

A Saved setup, and the file it exports to, stores the values the Garage has controls for and nothing else. The car's fixed values, such as wheelbase or tyre shape, come from the app. When a later version adds a tuned value, older setups get the stock one. Storing every value would keep an old setup driving exactly as it did, but it would also keep old physics alive in saved files, so improvements in later phases would never reach the player's own setups.

## Consequences

- A Saved setup reloads exactly, and gives the same drive in the same version of the app. After a change to the physics it can drive differently.
- When a tuned value is added, its stock value must leave the drive as it was before, or every older setup changes.
- The same rule covers car parts: a setup saved before parts existed loads with stock parts.
- Units and meanings of stored values can't change without converting older setups.
