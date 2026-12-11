declare module '*?raw' {
  const text: string;
  export default text;
}
/** A file as a data: URL, which Vite builds from an import that ends in ?inline. */
declare module '*?inline' {
  const url: string;
  export default url;
}
