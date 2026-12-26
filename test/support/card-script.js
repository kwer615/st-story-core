// The fixture stands in for the host's enabled character script. Do not infer
// a script from the template in production. The card project runs the real PNG.
import { createEngine as engine } from '../../lib/engine.js';
import { cardRuntime as runtime } from '../../lib/card-runtime.js';
import { bookContext } from '../../lib/recall.js';
import { projectPlot } from '../../lib/plot-window.js';
import { plan, plotReadings, readingFallback } from '../../lib/douluo-story.js';

const script = {
    id:'test-book', plan, plotReadings, readingFallback, projectPlot,
    readBook:(source,era)=>({...bookContext(source,era,true),novelLibrary:source?.novelLibrary})
};
const resolver=(_,spec)=>spec.base==='douluo'?script:null;
export const createEngine=(context,notify,model)=>engine(context,notify,model,resolver);
export const cardRuntime=(context,current,config)=>runtime(context,current,config,resolver);
