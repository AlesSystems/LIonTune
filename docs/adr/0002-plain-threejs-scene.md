# Plain Three.js for the 3D scene, React only for the interface

The 3D scene is plain Three.js, and React renders only menus and on-screen text. React Three Fiber would allow the scene to be written as components, but it adds a dependency and puts the 60 FPS loop inside React's world.

## Consequences

The renderer must stay replaceable. The simulation never imports it, and the scene only reads the simulation's state, so a later move to React Three Fiber or another renderer changes the scene code and nothing else.
