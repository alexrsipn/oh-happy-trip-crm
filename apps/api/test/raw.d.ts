// Importación de texto con Vite (`?raw`), solo en pruebas.
declare module '*?raw' {
  const content: string;
  export default content;
}
