// Every slide gets the testing footer; every slide after the title prints its number, as real lecture decks do.
document.querySelectorAll('.slide').forEach((slide, i) => {
  const footer = document.createElement('footer');
  footer.innerHTML = `<span>Knowsis sample deck · written for testing, not course material</span>${i ? `<b>${i + 1}</b>` : ''}`;
  slide.append(footer);
});
