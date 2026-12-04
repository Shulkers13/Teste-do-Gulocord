export interface GifItem {
  id: string;
  title: string;
  tags: string[];
}

export const gifFull = (g: Pick<GifItem, "id">) =>
  `https://media.giphy.com/media/${g.id}/giphy.gif`;

export const gifThumb = (g: Pick<GifItem, "id">) =>
  `https://media.giphy.com/media/${g.id}/200w.gif`;

export const GIF_FILTERS = [
  { id: "all", label: "Todos" },
  { id: "festa", label: "Festa" },
  { id: "feliz", label: "Feliz" },
  { id: "lol", label: "Engraçado" },
  { id: "omg", label: "OMG" },
  { id: "aplausos", label: "Aplausos" },
  { id: "sim", label: "Sim" },
  { id: "não", label: "Não" },
  { id: "facepalm", label: "Facepalm" },
  { id: "fofo", label: "Fofo" },
] as const;

export const GIFS: GifItem[] = [
  { id: "2Ggf1VVfhvnhP7VxPp", title: "Muito animado", tags: ["festa", "feliz", "animado", "excited", "party"] },
  { id: "GgfucmjvK6yXF5D5a5", title: "Pulando de alegria", tags: ["festa", "feliz", "pular", "party"] },
  { id: "f5P5j5G6q3r6hx1xUy", title: "Animado feliz", tags: ["feliz", "animado", "happy"] },
  { id: "10yw1wVHbLnfPu", title: "Correndo animado", tags: ["animado", "correr", "lol", "engraçado"] },
  { id: "vJ0M9O1zdZbWY", title: "Dançando animado", tags: ["dança", "festa", "dance", "feliz"] },
  { id: "yXolHtAqA8PkA", title: "Gato chocado", tags: ["omg", "gato", "chocado", "cat", "fofo"] },
  { id: "2Y4O8V7RUOe4", title: "Cachorro chocado", tags: ["omg", "cachorro", "dog", "fofo"] },
  { id: "G6HwU6fLgV7Cg", title: "Bebê chocado", tags: ["omg", "bebê", "chocado"] },
  { id: "3o7TKUYcsYcVFwaP4s", title: "Rindo muito", tags: ["omg", "rir", "lol", "engraçado", "funny"] },
  { id: "3o6ozhUPGlPr1VbGdG", title: "Dança OMG", tags: ["omg", "dança", "dance"] },
  { id: "5hHf5ZbvKtjYS", title: "Fogos de artifício", tags: ["festa", "parabéns", "fogos", "party"] },
  { id: "3og0IPxRzP8XdMx9Xe", title: "Fofo surpreso", tags: ["fofo", "cute", "omg"] },
  { id: "3osxYa9XF9jKgYnQ1e", title: "Explosão", tags: ["omg", "explosão", "wow"] },
  { id: "j2xVxJyPwDpfq", title: "Aplaudindo", tags: ["aplausos", "palmas", "clap", "parabéns"] },
  { id: "3oKIPvKjdGnHXZ9zCg", title: "Palmas", tags: ["aplausos", "palmas", "clap"] },
  { id: "3orieVzYB6Ye2QWkXG", title: "Parabéns com aplausos", tags: ["parabéns", "aplausos", "festa"] },
  { id: "jUbV6SPhul6Uo", title: "Homem aplaudindo", tags: ["aplausos", "palmas"] },
  { id: "3o7TKQjBxNxgPtTvTK", title: "Dança comemorando", tags: ["aplausos", "dança", "festa"] },
  { id: "hG8JgwOzS7Hf2", title: "Sim!", tags: ["sim", "yes", "ok"] },
  { id: "3o7TKzL9DV7RfNhphK", title: "Sim animado", tags: ["sim", "yes"] },
  { id: "l2JdKj6hJUQf5d5xu", title: "Confirmando", tags: ["sim", "yes", "ok"] },
  { id: "26AH6g5Uyj9FyH8Xm", title: "Concordando", tags: ["sim", "ok"] },
  { id: "3o7TKJNh11T1NhvZ44", title: "Sim, isso!", tags: ["sim", "yes"] },
  { id: "3oKIPc1IVeXLKMhZG0", title: "Estou certo", tags: ["sim", "certo"] },
  { id: "fYGKNl7mZsjyc", title: "Facepalm", tags: ["facepalm", "vergonha", "fail"] },
  { id: "3o85xkX7W8X3y3qPzu", title: "Facepalm", tags: ["facepalm", "fail"] },
  { id: "yUuQyV2hvHjI8", title: "Sem acreditar", tags: ["facepalm", "fail", "lol"] },
  { id: "mHU6EmsC6BjYg", title: "Não acredito", tags: ["facepalm", "fail"] },
  { id: "10f8c3q3gCacBK", title: "Que vergonha", tags: ["facepalm", "vergonha"] },
  { id: "l4FGn4VVzcLj8n7sA", title: "Você está errado", tags: ["não", "errado", "no"] },
  { id: "10Z6XpU6GcUYK0", title: "Errado", tags: ["não", "errado", "no"] },
  { id: "YRtLgsajXrz1FNJ6oy", title: "Moodman", tags: ["meme", "lol", "engraçado"] },
  { id: "2x0VePimPaFJDpGZ7H", title: "Reação", tags: ["reação", "lol", "engraçado"] },
  { id: "10zxDv7Hv5RF9C", title: "Clássico", tags: ["lol", "meme", "engraçado"] },
];
