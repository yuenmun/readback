// Creates a Google Doc in your own Drive from the bot's finished text.
function doPost(e) {
  try {
    var data = JSON.parse(e.postData.contents);
    var doc = DocumentApp.create(data.title);
    var body = doc.getBody();
    var previous = null;

    data.blocks.forEach(function (block) {
      if (block.type === 'rule') {
        body.appendHorizontalRule();
        previous = null;
        return;
      }
      var text = block.runs.map(function (r) { return r.t; }).join('');
      if (!text) return;
      var item;
      if (block.type === 'bullet' || block.type === 'number') {
        item = body.appendListItem(text);
        if (previous && previous.type === block.type) item.setListId(previous.item);
        item.setNestingLevel(block.level);
        item.setGlyphType(block.type === 'bullet' ? DocumentApp.GlyphType.BULLET : DocumentApp.GlyphType.NUMBER);
        previous = { type: block.type, item: item };
      } else {
        item = body.appendParagraph(text);
        item.setHeading(
          block.type !== 'heading' ? DocumentApp.ParagraphHeading.NORMAL
            : block.level === 1 ? DocumentApp.ParagraphHeading.HEADING1
            : block.level === 2 ? DocumentApp.ParagraphHeading.HEADING2
            : DocumentApp.ParagraphHeading.HEADING3);
        previous = null;
      }
      if (block.type !== 'heading') {
        var styled = item.editAsText();
        var at = 0;
        block.runs.forEach(function (r) {
          if (r.t.length) styled.setBold(at, at + r.t.length - 1, !!r.b);
          at += r.t.length;
        });
      }
    });

    // A new Doc starts with one empty line.
    if (body.getNumChildren() > 1) body.removeChild(body.getChild(0));
    doc.saveAndClose();
    return reply({ url: doc.getUrl() });
  } catch (err) {
    return reply({ error: String(err) });
  }
}

function reply(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}
