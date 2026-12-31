// clipper-lib 6.4.2 (Boost Software License)에서 쓰는 것만
declare module "clipper-lib" {
  export interface IntPoint {
    X: number;
    Y: number;
  }
  export type Path = IntPoint[];
  export interface ExPolygon {
    outer: Path;
    holes: Path[];
  }
  class PolyTree {}
  class Clipper {
    AddPaths(paths: Path[], type: number, closed: boolean): boolean;
    Execute(clip: number, solution: Path[] | PolyTree, subj: number, clipFill: number): boolean;
    static Area(path: Path): number;
    static CleanPolygon(path: Path, distance: number): Path;
  }
  const lib: {
    Clipper: typeof Clipper;
    PolyTree: typeof PolyTree;
    PolyType: { ptSubject: number; ptClip: number };
    ClipType: { ctIntersection: number; ctUnion: number; ctDifference: number; ctXor: number };
    PolyFillType: { pftEvenOdd: number; pftNonZero: number };
    JS: { PolyTreeToExPolygons(tree: PolyTree): ExPolygon[] };
  };
  export default lib;
}
