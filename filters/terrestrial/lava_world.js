
if (body instanceof T.Planet) {
    if (body.type === T.planetTypes.Terrestrial) {
        if (body.ocean === 'Lava' || getEyeballOcean(body)?.lavaClimate) {
            finish();
        }
    }
}
