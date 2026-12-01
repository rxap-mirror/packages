import { convertNxGenerator } from '@nx/devkit';
import generator from './generator';

const schematic = convertNxGenerator(generator as never);
export default schematic;
