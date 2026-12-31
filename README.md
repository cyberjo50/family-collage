# Family photo collage

A one-page family photo collage. Anyone with the link can look, print and download it;
anyone with the family passcode can swap photos and names from their phone.

- Page: `index.html` (hosted with GitHub Pages)
- Placeholder photos: `ph/` — free stock photos from Pixabay (Pixabay Content License)
- Photos and names people add are stored in Supabase (project `family-collage`).
  Changes go through the `save` edge function, which checks the family passcode.

To change the passcode, run this in the Supabase SQL editor:

    select public.set_family_passcode('new passcode here');

## Photo credits

Placeholder photos (`ph/`) and ready-made backgrounds (`bg/`) are free images from Pixabay (pixabay.com), used under the Pixabay Content License.

## Hawaii Trip tab

`hawaii.js` and `hawaii.css` add the trip tab (`#hawaii` opens it directly). The family uploads photos with the same
passcode; the browser then makes the slideshow video, the story video and the 8.5 x 11 collage. The trip dates are at
the top of `hawaii.js`. Photos go in the `photos` storage bucket under `trip/`; the tables are in `supabase/trip.sql`
and the passcode-checked `trip` edge function is in `supabase/functions/trip/`.

The Scrapbook page shows every photo by day and time. Its titles, stories and photo captions are drafted by Claude in a
chat session, not by the site, and written straight to the database: `trip_photos.caption` (120 letters, with
`caption_auto = true`) and `trip_story` (`key` is `intro` or a date like `2027-01-07`; `title_auto`/`body_auto = true`).
When drafting again, only fill text that is null or still marked auto; anything else was written by the family.
The table is in `supabase/trip-story.sql`.
