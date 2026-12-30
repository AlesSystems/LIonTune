# Own vehicle dynamics instead of Rapier's vehicle controller

Suspension, wheel spin and tyre forces are our own TypeScript. Rapier handles only the car body and collisions. Rapier ships a raycast vehicle controller that would drive sooner, but its API exposes no wheel inertia or slip ratio, which the drivetrain (Phase 2) and advanced tyres (Phase 5) both need, so starting from it would mean a rewrite.
