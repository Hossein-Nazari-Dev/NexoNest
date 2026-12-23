import math
import Rhino
import Rhino.Geometry as rg
import scriptcontext as sc


def find_extrusion(brep, tolerance, angle_tolerance):
    if not brep.IsValid or not brep.IsSolid:
        return None

    planes = []
    for face in brep.Faces:
        success, plane = face.TryGetPlane(tolerance)
        if success:
            planes.append((face, plane))

    for face, plane in planes:
        if face.Loops.Count != 1:
            continue

        for other_face, other_plane in planes:
            if face.FaceIndex == other_face.FaceIndex:
                continue

            dot = abs(rg.Vector3d.Multiply(plane.Normal, other_plane.Normal))
            if math.acos(min(1.0, dot)) > angle_tolerance:
                continue

            height = plane.DistanceTo(other_plane.Origin)
            if abs(height) <= tolerance:
                continue

            profile = face.OuterLoop.To3dCurve()
            if profile is None or not profile.IsClosed:
                continue

            extrusion = rg.Extrusion.Create(profile, plane, height, True)
            if extrusion is None or not extrusion.IsValid:
                continue

            candidate = extrusion.ToBrep(True)
            if (candidate is not None and candidate.IsValid
                    and candidate.IsSolid and brep.IsDuplicate(candidate, tolerance)):
                return extrusion

    return None


def main():
    doc = sc.doc
    tolerance = doc.ModelAbsoluteTolerance
    angle_tolerance = doc.ModelAngleToleranceRadians

    # Snapshot IDs before modifying the document.
    ids = []
    for obj in doc.Objects.GetObjectList(Rhino.DocObjects.ObjectType.Brep):
        if obj.IsDeleted or obj.IsHidden or obj.IsLocked or obj.IsReference:
            continue
        brep = obj.Geometry
        if isinstance(brep, rg.Brep) and brep.Faces.Count > 1:
            ids.append(obj.Id)

    converted = skipped = failed = 0
    undo = doc.BeginUndoRecord("NexoPure - Convert Extrusions")
    try:
        for index, object_id in enumerate(ids):
            try:
                obj = doc.Objects.FindId(object_id)
                if obj is None or not isinstance(obj.Geometry, rg.Brep):
                    skipped += 1
                    continue

                extrusion = find_extrusion(obj.Geometry, tolerance, angle_tolerance)
                if extrusion is None:
                    skipped += 1
                elif doc.Objects.Replace(object_id, extrusion):
                    converted += 1
                else:
                    failed += 1
            except Exception as error:
                failed += 1
                print("Error {}: {}".format(object_id, error))

            if (index + 1) % 500 == 0:
                print("Processed {} / {}".format(index + 1, len(ids)))
    finally:
        if undo:
            doc.EndUndoRecord(undo)
        doc.Views.Redraw()

    print("Polysurfaces: {}".format(len(ids)))
    print("Converted: {}".format(converted))
    print("Skipped: {}".format(skipped))
    print("Failed: {}".format(failed))


if __name__ == "__main__":
    main()

