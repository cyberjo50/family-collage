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
