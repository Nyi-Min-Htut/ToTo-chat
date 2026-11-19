export const legoAvatars = [
  { name: "Explorer", url: "/avatars/explorer.jpg" },
  { name: "Astronaut", url: "/avatars/astronaut.jpg" },
  { name: "Gardener", url: "/avatars/gardener.jpg" },
  { name: "Artist", url: "/avatars/artist.jpg" },
] as const;

export const profileAvatars = [
  ...legoAvatars,
  { name: "Fox", url: "/avatars/fox.jpg" },
  { name: "Cat", url: "/avatars/cat.jpg" },
  { name: "Bear", url: "/avatars/bear.jpg" },
  { name: "Frog", url: "/avatars/frog.jpg" },
] as const;
