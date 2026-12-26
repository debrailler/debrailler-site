# Interactive illustration

Try `Room 204!` in **Document** and select **Heatmap**, **Fit grid**, **Decode** and **Output**. Switch to **Signs** to see the same text on a mounted plaque. Choose **Locate**, **Crop** and **Cells** to follow the region reader. **View Braille** opens the transcript in a dialog. Close it with Escape or **Close**. **Replay demo** starts over, and **Reset** restores the original text. The scene description follows the selected step in both readers. Typing and initial autoplay stay quiet. A manually selected step announces its position and what the illustration shows. Open **Raised dots by cell** in the transcript for dot numbers and blank cells grouped by displayed row. Switch on **Reduce motion** below the step controls to step manually. The system preference also applies.

## Scope of the illustration

The demo accepts up to 48 characters across four lines. It covers English A–Z and a–z, digits, spaces, line breaks and `. , ; : ! ? ' -`. Each uppercase letter has an indicator. This simplified example omits contractions, language selection and other transcription rules.

`layout.js` generates dot coordinates. `recognition.js` adds small deterministic offsets to simulate measured candidates, fits a regular grid, decodes six-bit cells and converts the resulting masks to text. The Document example projects and straightens a sheet, then groups candidate peaks by tile. Signs builds a scene, finds a region around the simulated dots and combines two synthetic measurements in crop coordinates. The demo knows the rough spacing, row lengths, hard breaks and spaces at soft wraps. It does not process a photo, run the app models or measure their performance. Typed samples stay in memory in this tab.

The modules in `site/scripts/demo/` handle playback, input and the SVG view. `renderer.js` draws a paper or plaque substrate with instanced, tangent-continuous raised dots and contact shading with Three.js on WebGL 2 devices. The scene, mounting wall, right-angle corner and plaque use a common CSS 3D transform with the annotation layer. A change of view keeps the wall and sign aligned. The Document view bends the mesh and projects the dots along the local surface normal. It returns to a flat view for the measurement overlays. The renderer caps its resolution and schedules frames for changes. A shaded SVG keeps the same controls working without WebGL, after context loss and with reduced motion.

`reveal.js` starts both readers close to an occupied Braille cell. Each dot takes 620 ms to rise and settle. The center lifts first, the shoulders round out and the rim stays on the surface. The shader updates the highlights and shadows as the paper or metal moves. All dots finish before the camera pulls back from 1.65 to 2.78 seconds. In Signs the lettering and mounting screws follow the same view as the Braille. **Pause** holds the current view and **Continue** resumes it. Selecting **Orient** or **Scene**, replaying, resetting or switching readers restarts the opening.

Typing keeps the camera at the full view and raises only newly added dots with a shorter 320 ms rise and staggered starts. Neither schedule changes the order of the recognition data. WebGL stops requesting frames when the surface settles. Reduced motion and devices without WebGL use the completed static SVG.

## Reader walkthroughs

The walkthrough starts with Signs. Choose Document or Signs to switch between the two sequences. Selection stays put until you change it. Use Left, Right, Home or End to change tabs. Each numbered step opens a larger web app screenshot. **Open the web app** goes straight to the photo reader in the same tab. The gallery uses the same dialog. Escape or Close returns focus to the image control. The full-size link opens the original file. The inactive sequence keeps its place in the layout but leaves the reading and tab order. Without JavaScript, both sequences appear in full.

## Manual review

Target WCAG 2.2 AA. Automated scans cover only part of the standard. Check a narrow phone, desktop, 200% text, 400% browser zoom, forced colors, reduced motion and a WebGL 2 device. Confirm that focus stays visible and all controls work with the keyboard. Compare the raw cells and decoded text in **Braille & text**. Try pausing mid-opening, editing a sample and switching readers while the camera is moving.

With VoiceOver on iPhone and Mac, navigate by headings and landmarks. Use both readers, correct an invalid sample, step through a scan, then verify the decoded text and individual dot numbers. Check that typing and autoplay do not interrupt speech. Switch walkthroughs and comparison tabs, change gallery photos and listen for position, context and the reading in its language. Close each dialog and confirm focus returns to its opener. Navigate score cells by row and column, checking that the benchmark, reader, metric and result markers make sense without color.
