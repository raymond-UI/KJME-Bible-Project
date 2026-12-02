-- The Mac's upload reads and closes one book's cards at a time. Without this it scanned every card on the site.
CREATE INDEX cards_by_book ON cards (book, status);
