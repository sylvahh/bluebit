import { boot, showStartupError } from "./boot";
import { PanelApp } from "./ui/PanelApp";

boot("panel", <PanelApp />).catch(showStartupError);
