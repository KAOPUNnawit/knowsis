import { type DramaRow, parseDramas } from '@synapse/pipelines';
import tsv from '../../../data/dramas/episodes.tsv?raw';

/** The drama list (CC BY-SA 4.0), bundled so Hooks never come from model memory. */
export const DRAMAS: DramaRow[] = parseDramas(tsv);
