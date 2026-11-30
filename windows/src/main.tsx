import { boot, showStartupError } from "./boot";
import { MainApp } from "./ui/MainApp";

boot("main", <MainApp />)
  .then((store) => {
    // Show the window once the first frame is on screen, so it never flashes blank.
    requestAnimationFrame(() => requestAnimationFrame(() => void store.backend.ready()));
  })
  .catch(showStartupError);
